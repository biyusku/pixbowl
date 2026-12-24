import { expect, test } from "vitest";
import { openTestUser } from "../database.ts";
import { ACTIVITY_LEVELS, GOALS, SEXES } from "../../src/server/db/nutrition-schema.ts";
import { ACTIVITY, GOAL } from "../../src/server/services/profile-options.ts";
import { type Profile, updateProfile } from "../../src/server/services/profile.ts";
import { referenceValues } from "../../src/server/services/reference-values.ts";
import { roundAmount } from "../../src/server/services/round.ts";
import { suggestFor, suggestTargets } from "../../src/server/services/suggestion.ts";
import { getTargets } from "../../src/server/services/targets.ts";

const now = new Date("2026-12-19T12:00:00Z");
const manual = { actor: "manual" as const };

test("elle hesaplanmış erkek örneği", async () => {
  const me = await openTestUser();
  await updateProfile(me, manual, {
    birth_year: 2000,
    sex: "male",
    height_cm: 180,
    weight_kg: 80,
    activity_level: "moderate",
    goal: "lose",
  });
  // Bazal: 10×80 + 6,25×180 − 5×26 + 5 = 1800. Günlük: ×1,55 = 2790. Amaç: −%15 = 2371,5.
  // Protein: 1,6×80 = 128 g (512 kcal). Yağ: 2371,5×0,30 = 711,45 kcal = 79,05 g.
  // Karbonhidrat: (2371,5 − 512 − 711,45) / 4 = 287,01 g.
  expect(await suggestTargets(me, now)).toEqual({
    missing_fields: [],
    suggestion: { energy: 2372, protein: 128, carbs: 287, fat: 79 },
    reference_values: referenceValues("male", 26),
    basis: { age: 26, basal_energy: 1800, maintenance_energy: 2790, goal: "lose" },
  });
});

test("parça belgesindeki örnek: haftada 1–3 gün hareket, kiloyu korumak", async () => {
  const me = await openTestUser();
  const body = { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76 } as const;
  await updateProfile(me, manual, { ...body, activity_level: "light", goal: "maintain" });
  // Bazal: 760 + 1112,5 − 150 + 5 = 1727,5. ×1,375 = 2375,31. Protein 121,6 g (486,4 kcal).
  // Yağ: 712,59 kcal = 79,18 g. Karbonhidrat: (2375,31 − 486,4 − 712,59) / 4 = 294,08 g.
  expect(await suggestTargets(me, now)).toEqual({
    missing_fields: [],
    suggestion: { energy: 2375, protein: 122, carbs: 294, fat: 79 },
    reference_values: referenceValues("male", 30),
    basis: { age: 30, basal_energy: 1728, maintenance_energy: 2375, goal: "maintain" },
  });
});

test.each([
  // Bazal: 600 + 1031,25 − 150 − 161 = 1320,25. ×1,375 = 1815,34.
  // Protein 96 g, yağ 544,6 kcal = 60,51 g, karbonhidrat (1815,34 − 384 − 544,6) / 4 = 221,69 g.
  ["maintain", { energy: 1815, protein: 96, carbs: 222, fat: 61 }],
  // ×1,1 = 1996,88. Yağ 599,06 kcal = 66,56 g, karbonhidrat (1996,88 − 384 − 599,06) / 4 = 253,45 g.
  ["gain", { energy: 1997, protein: 96, carbs: 253, fat: 67 }],
] as const)("elle hesaplanmış kadın örneği, amaç %s", async (goal, suggestion) => {
  const me = await openTestUser();
  const body = { birth_year: 1996, sex: "female", height_cm: 165, weight_kg: 60, activity_level: "light" } as const;
  await updateProfile(me, manual, { ...body, goal });
  expect((await suggestTargets(me, now)).suggestion).toEqual(suggestion);
});

test("eksik profilde tahmin yürütmez, eksik alanları söyler", async () => {
  const me = await openTestUser();
  await updateProfile(me, manual, { birth_year: 2000, sex: "male", height_cm: 180, goal: "lose" });
  expect(await suggestTargets(me, now)).toEqual({
    missing_fields: ["weight_kg", "activity_level"],
    suggestion: null,
    reference_values: null,
    basis: null,
  });
});

test("öneri kendiliğinden hedef olmaz", async () => {
  const me = await openTestUser();
  await updateProfile(me, manual, {
    birth_year: 2000,
    sex: "male",
    height_cm: 180,
    weight_kg: 80,
    activity_level: "active",
    goal: "gain",
  });
  await suggestTargets(me, now);
  expect((await getTargets(me)).targets.find((item) => item.key === "energy")?.target).toBeNull();
});

test.each([
  [399.99999999999994, 400],
  [1.005, 1.01],
  [0.1 + 0.2, 0.3],
  [2.345, 2.35],
])("yuvarlama ikili sayı artıklarından etkilenmez: %d", (value, expected) => {
  expect(roundAmount(value)).toBe(expected);
});

test("hareket ve amaç açıklamaları azdan çoğa, veritabanındaki sırayla ve uygulanan katsayıyla yazar", () => {
  expect(Object.keys(ACTIVITY)).toEqual([...ACTIVITY_LEVELS]);
  expect(Object.keys(GOAL)).toEqual([...GOALS]);
  expect(GOAL.lose.meaning).toBe("günlük harcamanın %15 altı");
  expect(GOAL.gain.meaning).toBe("günlük harcamanın %10 üstü");
});

const BODY: Profile = { birth_year: 1996, sex: "female", height_cm: 170, weight_kg: 60, activity_level: "light", goal: "lose", time_zone: "Europe/Istanbul", day_start: "04:00" };

test("boyuna göre kilosu düşük olan vermek seçerse öneri korumaya göredir; sınır 18,5", () => {
  // 170 cm: 18,5 × 1,7² = 53,465 kg.
  const low = suggestFor({ ...BODY, weight_kg: 53.4 }, now);
  expect(low.basis?.goal).toBe("maintain");
  expect(low.suggestion).toEqual(suggestFor({ ...BODY, weight_kg: 53.4, goal: "maintain" }, now).suggestion);
  expect(suggestFor({ ...BODY, weight_kg: 53.5 }, now).basis?.goal).toBe("lose");
  // Öteki amaçlara dokunulmaz.
  expect(suggestFor({ ...BODY, weight_kg: 45, goal: "gain" }, now).basis?.goal).toBe("gain");
});

test("protein, beden kitle indeksi 30'a denk gelen kiloyla sınırlıdır; o kiloya kadar 1,6 g/kg değişmez", () => {
  const at = (height_cm: number, weight_kg: number) => suggestFor({ ...BODY, height_cm, weight_kg, goal: "maintain" }, now).suggestion;
  // 175 cm: 30 × 1,75² = 91,875 kg, 1,6 katı tam 147 g.
  expect([70, 85, 91, 91.875].map((weight) => at(175, weight)?.protein)).toEqual([112, 136, 146, 147]);
  expect([91.9, 92.5, 120, 250].map((weight) => at(175, weight)?.protein)).toEqual([147, 147, 147, 147]);
  // Sınır boyla değişir: 160 cm'de 76,8 kg, 190 cm'de 108,3 kg.
  expect([at(160, 120)?.protein, at(190, 120)?.protein, at(190, 100)?.protein]).toEqual([123, 173, 160]);
  // Kalan enerji karbonhidrata geçer. Bazal: 1200 + 1093,75 − 150 − 161 = 1982,75. ×1,375 = 2726,28.
  // Yağ 817,88 kcal = 90,88 g, karbonhidrat (2726,28 − 588 − 817,88) / 4 = 330,1 g.
  expect(at(175, 120)).toEqual({ energy: 2726, protein: 147, carbs: 330, fat: 91 });
});

test("uç bedenlerde öneri bazal metabolizmanın altına inmez, karbonhidrat sıfırın altına düşmez, makrolar kaloriyi tutar", () => {
  const extremes = SEXES.flatMap((sex) =>
    [2008, 1931].flatMap((birth_year) =>
      [140, 210].flatMap((height_cm) =>
        [35, 250].flatMap((weight_kg) =>
          ACTIVITY_LEVELS.flatMap((activity_level) => GOALS.map((goal) => ({ ...BODY, sex, birth_year, height_cm, weight_kg, activity_level, goal }))),
        ),
      ),
    ),
  );
  expect(extremes).toHaveLength(240);
  for (const profile of extremes) {
    const { suggestion, basis } = suggestFor(profile, now);
    if (!suggestion || !basis) throw new Error("öneri yok");
    const { energy, protein, carbs, fat } = suggestion;
    const name = JSON.stringify(profile);
    expect(energy, name).toBeGreaterThanOrEqual(basis.basal_energy);
    expect(energy, name).toBeLessThan(10_000);
    // 210 cm'de sınır 132,3 kg'dır.
    expect(protein, name).toBeLessThanOrEqual(212);
    expect(Math.min(protein, carbs, fat), name).toBeGreaterThan(0);
    // Yuvarlama payı: protein ve karbonhidratta yarım gram 2 kcal, yağda 4,5 kcal.
    expect(Math.abs(protein * 4 + carbs * 4 + fat * 9 - energy), name).toBeLessThanOrEqual(9);
  }
  // Kabul edilen en uç beden: protein kaloriden çok enerji ister.
  expect(suggestFor({ ...BODY, birth_year: 1900, height_cm: 100, weight_kg: 25, activity_level: "sedentary" }, now).suggestion?.carbs).toBe(0);
});
