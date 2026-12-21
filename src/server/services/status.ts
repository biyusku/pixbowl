import { roundPercent } from "./round.ts";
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

/**
 * Gösterilen değerin hedefe oranı (tam sayı) ve durumu. Yuvarlanan yüzde durumla çelişmesin diye
 * sınırın doğru yanında tutulur: 399 mg / 400 mg hedefte "%100" değil "%99" yazar, çünkü hedef tutmadı.
 */
export function compareToTarget(value: number, target: Pick<Target, "amount" | "type">) {
  const status = statusOf(value, target);
  const rounded = roundPercent((value / target.amount) * 100);
  const percent =
    status === "low" ? Math.min(rounded, 49)
    : status === "over" ? Math.max(rounded, 101)
    : target.type === "min" && status === "neutral" ? Math.min(rounded, 99)
    : rounded;
  return { percent, status };
}
