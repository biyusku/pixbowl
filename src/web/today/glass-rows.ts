import type { NutrientSummary } from "../api.ts";

/** Bardağın içindeki satır sayısı ve ağzının üstünde kalan boşluk, piksel olarak. */
export const ROWS = 14;
export const TOP = 2;

/**
 * Bardağın kaç satırı dolu. Biraz bile içildiyse en az bir satır su, hedefe varmadan en az bir satır boşluk görünür.
 * Hedef yoksa ne kadarının dolduğu bilinmez: su içildiyse bardak yarımdır.
 */
export function filledRows({ total, target, target_percent }: Pick<NutrientSummary, "total" | "target" | "target_percent">): number {
  if (!total) return 0;
  if (!target || target_percent === null) return ROWS / 2;
  if (total >= target.amount) return ROWS;
  return Math.min(ROWS - 1, Math.max(1, Math.round((target_percent / 100) * ROWS)));
}
