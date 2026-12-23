import { read, type UserDb } from "../../src/server/db/user.ts";
import { readEntries } from "../../src/server/services/entries.ts";
import { ServiceError } from "../../src/server/services/errors.ts";
import { readFoods } from "../../src/server/services/foods.ts";

export const entriesById = (me: UserDb, ids: number[]) => read(me, (user) => readEntries(user, ids));
export const foodsById = (me: UserDb, ids: number[]) => read(me, (user) => readFoods(user, ids));

/** Fonksiyonun ServiceError verdiğini denetler ve hatayı döndürür. */
export async function errorOf(run: () => unknown): Promise<ServiceError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof ServiceError) return error;
    throw error;
  }
  throw new Error("ServiceError bekleniyordu, fonksiyon hata vermedi");
}

export const problemsOf = async (run: () => unknown) => (await errorOf(run)).problems;

/** Kavrulmuş kabak çekirdeği, kabuklu. Besin değerleri örnektir. */
export const PUMPKIN_SEEDS = {
  name: "Kabak çekirdeği",
  brand: null,
  aliases: ["kabuklu kavrulmuş çekirdek"],
  edible_ratio: 0.7,
  default_portion_g: 30,
  source: "general_estimate" as const,
  verified: false,
  nutrients_per_100g: { energy: 574, protein: 30, fat: 49, magnesium: 550, sodium: 18 },
};

/** Geçerli bir serbest kayıt. */
export const freeEntry = (over: object = {}) => ({
  eaten_at: "2026-12-19",
  meal: "lunch" as const,
  name: "Mercimek çorbası",
  nutrients: { energy: 180, protein: 9 } as Record<string, number | null>,
  source: "general_estimate" as const,
  confidence: "medium" as const,
  ...over,
});

/** Kütüphanedeki 1 numaralı yiyecekten geçerli bir kayıt. */
export const libraryEntry = (over: object = {}) => ({
  eaten_at: "2026-12-19",
  meal: "snack" as const,
  food_id: 1,
  grams: 80,
  source: "weighed" as const,
  confidence: "high" as const,
  ...over,
});

/** Toplamı 1095 kcal, 32 g protein, 2460 mg sodyum eden, bazı besinleri boş bırakılmış üç örnek kayıt. */
export const THREE_ENTRIES = [
  freeEntry({
    name: "Soslu makarna",
    nutrients: { energy: 620, protein: 13.5, sodium: 2400, iron: null },
    source: "label",
    confidence: "high",
  }),
  freeEntry({ name: "Elma suyu ve ayran", meal: "snack", nutrients: { energy: 155, protein: 1.7, sodium: 60 } }),
  freeEntry({
    name: "Kabak çekirdeği",
    meal: "snack",
    grams: 56,
    nutrients: { energy: 320, protein: 16.8, magnesium: 308 },
    source: "photo_estimate",
    confidence: "low",
  }),
];
