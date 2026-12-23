import { expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { ACTIVITY_LEVELS, GOALS } from "../../src/server/db/nutrition-schema.ts";
import { ACTIVITY, GOAL } from "../../src/server/services/profile-options.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { roundAmount } from "../../src/server/services/round.ts";
import { suggestTargets } from "../../src/server/services/suggestion.ts";
import { getTargets } from "../../src/server/services/targets.ts";

const now = new Date("2026-12-19T12:00:00Z");
const manual = { actor: "manual" as const };

test("elle hesaplanmış erkek örneği", async () => {
  const db = await openTestDatabase();
  await updateProfile(db, manual, {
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
  expect(await suggestTargets(db, now)).toEqual({
    missing_fields: [],
    suggestion: { energy: 2372, protein: 128, carbs: 287, fat: 79 },
    basis: { age: 26, basal_energy: 1800, maintenance_energy: 2790 },
  });
});

test("parça belgesindeki örnek: haftada 1–3 gün hareket, kiloyu korumak", async () => {
  const db = await openTestDatabase();
  const body = { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76 } as const;
  await updateProfile(db, manual, { ...body, activity_level: "light", goal: "maintain" });
  // Bazal: 760 + 1112,5 − 150 + 5 = 1727,5. ×1,375 = 2375,31. Protein 121,6 g (486,4 kcal).
  // Yağ: 712,59 kcal = 79,18 g. Karbonhidrat: (2375,31 − 486,4 − 712,59) / 4 = 294,08 g.
  expect(await suggestTargets(db, now)).toEqual({
    missing_fields: [],
    suggestion: { energy: 2375, protein: 122, carbs: 294, fat: 79 },
    basis: { age: 30, basal_energy: 1728, maintenance_energy: 2375 },
  });
});

test.each([
  // Bazal: 600 + 1031,25 − 150 − 161 = 1320,25. ×1,375 = 1815,34.
  // Protein 96 g, yağ 544,6 kcal = 60,51 g, karbonhidrat (1815,34 − 384 − 544,6) / 4 = 221,69 g.
  ["maintain", { energy: 1815, protein: 96, carbs: 222, fat: 61 }],
  // ×1,1 = 1996,88. Yağ 599,06 kcal = 66,56 g, karbonhidrat (1996,88 − 384 − 599,06) / 4 = 253,45 g.
  ["gain", { energy: 1997, protein: 96, carbs: 253, fat: 67 }],
] as const)("elle hesaplanmış kadın örneği, amaç %s", async (goal, suggestion) => {
  const db = await openTestDatabase();
  const body = { birth_year: 1996, sex: "female", height_cm: 165, weight_kg: 60, activity_level: "light" } as const;
  await updateProfile(db, manual, { ...body, goal });
  expect((await suggestTargets(db, now)).suggestion).toEqual(suggestion);
});

test("eksik profilde tahmin yürütmez, eksik alanları söyler", async () => {
  const db = await openTestDatabase();
  await updateProfile(db, manual, { birth_year: 2000, sex: "male", height_cm: 180, goal: "lose" });
  expect(await suggestTargets(db, now)).toEqual({
    missing_fields: ["weight_kg", "activity_level"],
    suggestion: null,
    basis: null,
  });
});

test("öneri kendiliğinden hedef olmaz", async () => {
  const db = await openTestDatabase();
  await updateProfile(db, manual, {
    birth_year: 2000,
    sex: "male",
    height_cm: 180,
    weight_kg: 80,
    activity_level: "active",
    goal: "gain",
  });
  await suggestTargets(db, now);
  expect((await getTargets(db)).targets.find((item) => item.key === "energy")?.target).toBeNull();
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
