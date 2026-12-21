import { roundPercent } from "./round.ts";
import type { Target } from "./targets.ts";

/** low: hedefin yarısının altı. met: hedef tuttu. over: üst sınır ya da tamam aralığı aşıldı. neutral: kalan her durum. */
export const STATUSES = ["low", "neutral", "met", "over"] as const;
export type Status = (typeof STATUSES)[number];

/**
 * `around` hedefin toleransı, tek yeri burasıdır: hedefin yüzdesi olarak tamam sayılan aralık (uçlar
 * dahil). Yarısının altı `low`, aralığın üstü `over`.
 */
export const AROUND = { low_below: 50, met_from: 90, met_to: 110 } as const;

/** Hedef türlerinin anlamı. Site seçim listesinde bunu gösterir; araçlar aşağıdaki tek cümleyi. */
export const TARGET_TYPE_MEANINGS: Record<Target["type"], string> = {
  min: "ulaşılacak hedef",
  max: "aşılmayacak üst sınır",
  around: `hedefin %${AROUND.met_from}–${AROUND.met_to} arası tamam sayılır`,
};
export const TARGET_TYPE_MEANING =
  `min: ${TARGET_TYPE_MEANINGS.min}, max: ${TARGET_TYPE_MEANINGS.max}, ` +
  `around: yaklaşılacak değer (${TARGET_TYPE_MEANINGS.around})`;

/** Durumların araç açıklamalarındaki anlamı; sayılar yukarıdaki sabitlerden gelir. */
export const STATUS_MEANING =
  `met: min hedefe ulaştı ya da around hedefin %${AROUND.met_from}–${AROUND.met_to} arasında; ` +
  `low: min ya da around hedefin yarısının altında; over: max sınırı ya da around hedefin %${AROUND.met_to} üstü aşıldı; ` +
  "neutral: bunların hiçbiri";

/**
 * Gösterilen (yuvarlanmış) değerin hedefe oranı (tam sayı) ve durumu; sitenin renk kuralı da budur.
 * Gösterilen değerle çağrılır ki ekranda "400" yazarken durum "hedefe ulaşılmadı" demesin.
 *
 * min ve max hedefte durum değerden gelir ve yüzde sınırın doğru yanında tutulur: 399 mg / 400 mg
 * hedefte "%100" değil "%99" yazar. around hedefte durum, gösterilen tam sayı yüzdeden gelir.
 */
export function compareToTarget(value: number, { amount, type }: Pick<Target, "amount" | "type">) {
  const rounded = roundPercent((value / amount) * 100);
  if (type === "around") {
    const status: Status =
      rounded < AROUND.low_below ? "low"
      : rounded > AROUND.met_to ? "over"
      : rounded >= AROUND.met_from ? "met"
      : "neutral";
    return { percent: rounded, status };
  }
  if (type === "max") {
    return value > amount ? { percent: Math.max(rounded, 101), status: "over" as const } : { percent: rounded, status: "neutral" as const };
  }
  if (value >= amount) return { percent: rounded, status: "met" as const };
  if (value < amount / 2) return { percent: Math.min(rounded, 49), status: "low" as const };
  return { percent: Math.min(rounded, 99), status: "neutral" as const };
}

/** around hedefte tamam sayılan aralık, hedefin yüzdesi olarak; öteki türlerde yoktur. Site çubukta bant çizer. */
export const metRangeOf = (target: Pick<Target, "type"> | null) =>
  target?.type === "around" ? { from: AROUND.met_from, to: AROUND.met_to } : null;
