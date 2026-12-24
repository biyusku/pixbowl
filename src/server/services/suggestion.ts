import type { UserData } from "../db/user.ts";
import { dayOf } from "./day.ts";
import { getProfile, type Profile } from "./profile.ts";
import { ACTIVITY, GOAL } from "./profile-options.ts";
import { type ReferenceValue, referenceValues } from "./reference-values.ts";
import { roundSuggestion } from "./round.ts";

/** Önerinin öteki varsayılanları (kararlar.md, veri modeli kararları 6. madde). Kullanıcı onayı bekliyor. */
const PROTEIN_G_PER_KG = 1.6;
/**
 * Proteine giren kilonun üst sınırı, beden kitle indeksiyle. Protein ihtiyacı yağ dokusuyla artmaz: sınırsız kural 250
 * kiloda günde 400 g isterdi, 175 cm'de bu sınırla en çok 147 g çıkar.
 */
const PROTEIN_MAX_BMI = 30;
const FAT_ENERGY_SHARE = 0.3;

/** Beden kitle indeksi bunun altındaysa kilo verme önerilmez (Dünya Sağlık Örgütü'nün yetişkin sınırı). */
const UNDERWEIGHT_BMI = 18.5;

const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 };

const REQUIRED = ["birth_year", "sex", "height_cm", "weight_kg", "activity_level", "goal"] as const;
type Body = { [Key in (typeof REQUIRED)[number]]: NonNullable<Profile[Key]> };

export type TargetSuggestion = {
  /** Profilde eksik olan alanlar. Biri bile eksikse öneri hesaplanmaz. */
  missing_fields: (typeof REQUIRED)[number][];
  /** Günlük kcal ve gram, besin anahtarlarıyla. Hedef olarak yazılmaz; kullanıcı isterse yazar. */
  suggestion: { energy: number; protein: number; carbs: number; fat: number } | null;
  /** Yaşına ve cinsiyetine göre resmî günlük değerler. Bunlar da hedef olarak yazılmış değildir. */
  reference_values: ReferenceValue[] | null;
  /**
   * Hesabın ara değerleri: bazal metabolizma ve amaç uygulanmadan önceki günlük harcama. `goal` hesapta kullanılan
   * amaçtır; boyuna göre kilosu düşük olan "lose" seçtiyse "maintain" olur.
   */
  basis: { age: number; basal_energy: number; maintenance_energy: number; goal: Body["goal"] } | null;
};

/** Profil, eksik alanları ve ondan hesaplanan öneriyle: araçların da sitenin de profil yanıtı. */
export const withSuggestion = (profile: Profile, now = new Date()) => ({ profile, ...suggestFor(profile, now) });

export const suggestTargets = async (user: UserData, now = new Date()) => suggestFor(await getProfile(user), now);

/** Profilden kalori ve makro önerisi: Mifflin-St Jeor, hareket katsayısı ve amaç. */
export function suggestFor(profile: Profile, now = new Date()): TargetSuggestion {
  const missing_fields = REQUIRED.filter((field) => profile[field] === null);
  if (missing_fields.length > 0) return { missing_fields, suggestion: null, reference_values: null, basis: null };
  const { birth_year, sex, height_cm, weight_kg, activity_level, goal: wanted } = profile as Body;
  const height_m2 = (height_cm / 100) ** 2;
  const underweight = weight_kg / height_m2 < UNDERWEIGHT_BMI;
  const goal = wanted === "lose" && underweight ? "maintain" : wanted;

  // Profilde doğum günü yok, yalnızca yıl var: yaş en fazla bir yıl, sonuç en fazla birkaç kcal sapar.
  const age = Number(dayOf(now, profile).slice(0, 4)) - birth_year;
  const basal = 10 * weight_kg + 6.25 * height_cm - 5 * age + (sex === "male" ? 5 : -161);
  const maintenance = basal * ACTIVITY[activity_level].factor;
  // En küçük hareket ve amaç katsayısının çarpımı 1'in üstündedir: öneri bazal metabolizmanın altına inmez.
  const energy = maintenance * GOAL[goal].factor;
  const protein = Math.min(weight_kg, PROTEIN_MAX_BMI * height_m2) * PROTEIN_G_PER_KG;
  const fat = (energy * FAT_ENERGY_SHARE) / KCAL_PER_G.fat;
  // Çok küçük ve çok yaşlı bir bedende protein tek başına kalan enerjiyi aşabilir.
  const carbs = Math.max(0, energy - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat) / KCAL_PER_G.carbs;

  return {
    missing_fields: [],
    suggestion: {
      energy: roundSuggestion(energy),
      protein: roundSuggestion(protein),
      carbs: roundSuggestion(carbs),
      fat: roundSuggestion(fat),
    },
    reference_values: referenceValues(sex, age),
    basis: {
      age,
      basal_energy: roundSuggestion(basal),
      maintenance_energy: roundSuggestion(maintenance),
      goal,
    },
  };
}
