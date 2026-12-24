import { expect, test } from "vitest";
import { ACTIVITY, GOAL } from "../../src/server/services/profile-options.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { referenceValues } from "../../src/server/services/reference-values.ts";
import { startSite } from "../http/helpers.ts";
import { newId, startTools } from "./helpers.ts";

const BODY = {
  birth_year: 1996,
  sex: "male" as const,
  height_cm: 180,
  weight_kg: 80,
  activity_level: "moderate" as const,
  goal: "maintain" as const,
};

/**
 * Elle: yaş 2026 - 1996 = 30. Bazal 10×80 + 6,25×180 - 5×30 + 5 = 1780. Günlük 1780 × 1,55 = 2759.
 * Protein 80 × 1,6 = 128 g; yağ 2759 × 0,30 / 9 = 91,97 g; karbonhidrat (2759 - 512 - 827,7) / 4 = 354,8 g.
 */
const SUGGESTED = {
  missing_fields: [],
  suggestion: { energy: 2759, protein: 128, carbs: 355, fat: 92 },
  basis: { age: 30, basal_energy: 1780, maintenance_energy: 2759 },
};

test("get_profile eksik profilde hangi alanların eksik olduğunu söyler, öneri vermez", async () => {
  const { call, me } = await startTools();
  await updateProfile(me, { actor: "manual" }, { sex: "male", height_cm: 180 });
  const { data } = await call("get_profile");
  expect(data).toEqual({
    profile: {
      birth_year: null,
      sex: "male",
      height_cm: 180,
      weight_kg: null,
      activity_level: null,
      goal: null,
      time_zone: "Europe/Istanbul",
      day_start: "04:00",
    },
    missing_fields: ["birth_year", "weight_kg", "activity_level", "goal"],
    suggestion: null,
    reference_values: null,
    basis: null,
  });
});

test("get_profile dolu profilde elle hesaplanan öneriyi taşır", async () => {
  const { call, me } = await startTools();
  await updateProfile(me, { actor: "manual" }, BODY);
  const { data } = await call("get_profile");
  expect(data).toMatchObject({ profile: BODY, ...SUGGESTED });
  // Resmî değerler set_targets'a olduğu gibi verilebilir; kimse vermedikçe hedef değildir.
  expect(data.reference_values).toEqual(referenceValues("male", 30));
  const targets = data.reference_values.map((value: object) => ({ ...value, valid_from: "2026-12-19" }));
  expect((await call("set_targets", { ...newId(), targets })).isError).toBe(false);
});

test("update_profile yalnızca verilen alanı değiştirir, öneriyi yeni bilgilerle verir", async () => {
  const { call, me } = await startTools();
  expect((await call("update_profile", { ...newId(), ...BODY })).data).toMatchObject({ profile: BODY, ...SUGGESTED });
  // Amaç lose: 2759 × 0,85 = 2345,15.
  const { data } = await call("update_profile", { ...newId(), goal: "lose" });
  expect(data).toMatchObject({ profile: { ...BODY, goal: "lose" }, suggestion: { energy: 2345, protein: 128 } });
  expect(await getProfile(me)).toMatchObject({ ...BODY, goal: "lose", day_start: "04:00" });
});

test("protein sınırını aşan bedende Claude ile site aynı öneriyi verir", async () => {
  const { app, call } = await startTools();
  const { data } = await call("update_profile", { ...newId(), ...BODY, height_cm: 175, weight_kg: 120 });
  expect(data.suggestion.protein).toBe(147);
  expect((await call("get_profile")).data).toEqual(data);
  expect((await (await startSite(app)).call("GET", "/api/profile")).data).toEqual(data);
});

test("birimi yanlış boy, boş çağrı ve bilinmeyen alan araç hatasıdır", async () => {
  const { call, me } = await startTools();
  const metres = await call("update_profile", { ...newId(), height_cm: 1.8 });
  expect(metres).toMatchObject({ isError: true, data: { problems: [{ field: "height_cm", received: 1.8 }] } });
  expect((await call("update_profile", newId())).isError).toBe(true);
  expect((await call("update_profile", { ...newId(), age: 30 })).text).toContain("age");
  expect((await getProfile(me)).height_cm).toBeNull();
});

test("aynı istek yeniden gelince sonraki değişiklik geri alınmaz", async () => {
  const { call, me } = await startTools();
  const request = { ...newId(), weight_kg: 80 };
  const first = await call("update_profile", request);
  await call("update_profile", { ...newId(), weight_kg: 79 });
  expect((await call("update_profile", request)).data).toEqual(first.data);
  expect((await getProfile(me)).weight_kg).toBe(79);
});

test("update_profile hareket ve amaç açıklamalarını sitenin de kullandığı yerden alır", async () => {
  const { client } = await startTools();
  const { tools } = await client.listTools();
  const description = tools.find(({ name }) => name === "update_profile")?.description ?? "";
  for (const [key, { meaning }] of [...Object.entries(ACTIVITY), ...Object.entries(GOAL)]) {
    expect(description).toMatch(new RegExp(`${key} [^,.]*${meaning}`));
  }
});
