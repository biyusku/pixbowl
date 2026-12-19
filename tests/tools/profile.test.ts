import { expect, test } from "vitest";
import { updateProfile } from "../../src/server/services/profile.ts";
import { startTools } from "./helpers.ts";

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
  const { call, db } = await startTools();
  updateProfile(db, { actor: "manual" }, { sex: "male", height_cm: 180 });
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
    basis: null,
  });
});

test("get_profile dolu profilde elle hesaplanan öneriyi taşır", async () => {
  const { call, db } = await startTools();
  updateProfile(db, { actor: "manual" }, BODY);
  expect((await call("get_profile")).data).toMatchObject({ profile: BODY, ...SUGGESTED });
});
