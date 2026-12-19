import { expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { roundAmount } from "../../src/server/services/round.ts";
import { suggestTargets } from "../../src/server/services/suggestion.ts";
import { getTargets } from "../../src/server/services/targets.ts";

const now = new Date("2026-12-19T12:00:00Z");
const manual = { actor: "manual" as const };

test("elle hesaplanmış erkek örneği", () => {
  const { db } = openDatabase(":memory:");
  updateProfile(db, manual, {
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
  expect(suggestTargets(db, now)).toEqual({
    missing_fields: [],
    suggestion: { energy: 2372, protein: 128, carbs: 287, fat: 79 },
    basis: { age: 26, basal_energy: 1800, maintenance_energy: 2790 },
  });
});

test.each([
  // Bazal: 600 + 1031,25 − 150 − 161 = 1320,25. ×1,375 = 1815,34.
  // Protein 96 g, yağ 544,6 kcal = 60,51 g, karbonhidrat (1815,34 − 384 − 544,6) / 4 = 221,69 g.
  ["maintain", { energy: 1815, protein: 96, carbs: 222, fat: 61 }],
  // ×1,1 = 1996,88. Yağ 599,06 kcal = 66,56 g, karbonhidrat (1996,88 − 384 − 599,06) / 4 = 253,45 g.
  ["gain", { energy: 1997, protein: 96, carbs: 253, fat: 67 }],
] as const)("elle hesaplanmış kadın örneği, amaç %s", (goal, suggestion) => {
  const { db } = openDatabase(":memory:");
  const body = { birth_year: 1996, sex: "female", height_cm: 165, weight_kg: 60, activity_level: "light" } as const;
  updateProfile(db, manual, { ...body, goal });
  expect(suggestTargets(db, now).suggestion).toEqual(suggestion);
});

test("eksik profilde tahmin yürütmez, eksik alanları söyler", () => {
  const { db } = openDatabase(":memory:");
  updateProfile(db, manual, { birth_year: 2000, sex: "male", height_cm: 180, goal: "lose" });
  expect(suggestTargets(db, now)).toEqual({
    missing_fields: ["weight_kg", "activity_level"],
    suggestion: null,
    basis: null,
  });
});

test("öneri kendiliğinden hedef olmaz", () => {
  const { db } = openDatabase(":memory:");
  updateProfile(db, manual, {
    birth_year: 2000,
    sex: "male",
    height_cm: 180,
    weight_kg: 80,
    activity_level: "active",
    goal: "gain",
  });
  suggestTargets(db, now);
  expect(getTargets(db).targets.find((item) => item.key === "energy")?.target).toBeNull();
});

test.each([
  [399.99999999999994, 400],
  [1.005, 1.01],
  [0.1 + 0.2, 0.3],
  [2.345, 2.35],
])("yuvarlama ikili sayı artıklarından etkilenmez: %d", (value, expected) => {
  expect(roundAmount(value)).toBe(expected);
});
