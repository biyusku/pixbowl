import type { Target } from "./targets.ts";

/** low: hedefin yarısının altı. met: hedef tuttu. over: üst sınır aşıldı. neutral: kalan her durum. */
export const STATUSES = ["low", "neutral", "met", "over"] as const;
export type Status = (typeof STATUSES)[number];

/**
 * Sitenin renk kuralı; hesaplandığı tek yer burasıdır. Gösterilen (yuvarlanmış) değerle çağrılır ki
 * ekranda "400" yazarken durum "hedefe ulaşılmadı" demesin.
 */
export function statusOf(value: number, { amount, type }: Pick<Target, "amount" | "type">): Status {
  if (type === "max") return value > amount ? "over" : "neutral";
  if (value >= amount) return "met";
  return value < amount / 2 ? "low" : "neutral";
}
