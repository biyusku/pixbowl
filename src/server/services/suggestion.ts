import type { ACTIVITY_LEVELS, GOALS } from "../db/nutrition-schema.ts";
import type { Reader } from "../db/client.ts";
import { dayOf } from "./day.ts";
import { getProfile, type Profile } from "./profile.ts";
import { roundSuggestion } from "./round.ts";

/** Önerinin bütün varsayılanları (kararlar.md, veri modeli kararları 6. madde). Kullanıcı onayı bekliyor. */
const ACTIVITY_FACTOR: Record<(typeof ACTIVITY_LEVELS)[number], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};
const GOAL_FACTOR: Record<(typeof GOALS)[number], number> = { lose: 0.85, maintain: 1, gain: 1.1 };
const PROTEIN_G_PER_KG = 1.6;
const FAT_ENERGY_SHARE = 0.3;

const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 };

const REQUIRED = ["birth_year", "sex", "height_cm", "weight_kg", "activity_level", "goal"] as const;
type Body = { [Key in (typeof REQUIRED)[number]]: NonNullable<Profile[Key]> };

export type TargetSuggestion = {
  /** Profilde eksik olan alanlar. Biri bile eksikse öneri hesaplanmaz. */
  missing_fields: (typeof REQUIRED)[number][];
  /** Günlük kcal ve gram, besin anahtarlarıyla. Hedef olarak yazılmaz; kullanıcı isterse yazar. */
  suggestion: { energy: number; protein: number; carbs: number; fat: number } | null;
  /** Hesabın ara değerleri: bazal metabolizma ve amaç uygulanmadan önceki günlük harcama. */
  basis: { age: number; basal_energy: number; maintenance_energy: number } | null;
};

export const suggestTargets = (db: Reader, now = new Date()) => suggestFor(getProfile(db), now);

/** Profilden kalori ve makro önerisi: Mifflin-St Jeor, hareket katsayısı ve amaç. */
export function suggestFor(profile: Profile, now = new Date()): TargetSuggestion {
  const missing_fields = REQUIRED.filter((field) => profile[field] === null);
  if (missing_fields.length > 0) return { missing_fields, suggestion: null, basis: null };
  const { birth_year, sex, height_cm, weight_kg, activity_level, goal } = profile as Body;

  // Profilde doğum günü yok, yalnızca yıl var: yaş en fazla bir yıl, sonuç en fazla birkaç kcal sapar.
  const age = Number(dayOf(now, profile).slice(0, 4)) - birth_year;
  const basal = 10 * weight_kg + 6.25 * height_cm - 5 * age + (sex === "male" ? 5 : -161);
  const maintenance = basal * ACTIVITY_FACTOR[activity_level];
  const energy = maintenance * GOAL_FACTOR[goal];
  const protein = weight_kg * PROTEIN_G_PER_KG;
  const fat = (energy * FAT_ENERGY_SHARE) / KCAL_PER_G.fat;
  const carbs = (energy - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat) / KCAL_PER_G.carbs;

  return {
    missing_fields: [],
    suggestion: {
      energy: roundSuggestion(energy),
      protein: roundSuggestion(protein),
      carbs: roundSuggestion(carbs),
      fat: roundSuggestion(fat),
    },
    basis: {
      age,
      basal_energy: roundSuggestion(basal),
      maintenance_energy: roundSuggestion(maintenance),
    },
  };
}
