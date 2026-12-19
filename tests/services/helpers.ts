import { ServiceError } from "../../src/server/services/errors.ts";

/** Fonksiyonun ServiceError verdiğini denetler ve hatayı döndürür. */
export function errorOf(run: () => unknown): ServiceError {
  try {
    run();
  } catch (error) {
    if (error instanceof ServiceError) return error;
    throw error;
  }
  throw new Error("ServiceError bekleniyordu, fonksiyon hata vermedi");
}

export const problemsOf = (run: () => unknown) => errorOf(run).problems;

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
