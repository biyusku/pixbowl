import { and, between, count, countDistinct, eq, isNull, max, sum } from "drizzle-orm";
import type * as z from "zod";
import type { Reader } from "../db/client.ts";
import { entries, entryNutrients } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { isoDate, oneOf, parseInput, strictObject } from "./input.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { PERIODS, type Period, periodRange } from "./period.ts";
import { getProfile } from "./profile.ts";
import { roundAmount, roundPercent } from "./round.ts";
import { type Status, statusOf } from "./status.ts";
import { type Target, targetsOn } from "./targets.ts";

export const getSummaryInput = strictObject({
  period: oneOf(PERIODS).default("day"),
  date: isoDate.optional().describe("Dönemin içindeki herhangi bir gün. Verilmezse bugün"),
});

export type NutrientSummary = Nutrient & {
  /** Dönemin toplamı. Hiçbir kayıtta verisi yoksa null: bilinmiyor, sıfır değil. */
  total: number | null;
  /** Toplam, dönemdeki gün sayısına değil kayıtlı gün sayısına bölünür. */
  daily_average: number | null;
  /** Bu besinin değeri bilinen kayıt sayısı; `entry_count` ile karşılaştırılır. */
  entries_with_data: number;
  /** `target_date` gününde geçerli günlük hedef; hedefsiz besinde null. */
  target: Target | null;
  /** Günlük ortalamanın hedefe oranı. Hedef ya da veri yoksa null. */
  target_percent: number | null;
  /** Günlük ortalamanın hedefe göre durumu. Hedef ya da veri yoksa null. */
  status: Status | null;
};

export type Summary = {
  period: Period;
  date_from: string;
  date_to: string;
  /** Silinmemiş en az bir kaydı olan gün sayısı. */
  logged_days: number;
  entry_count: number;
  /**
   * Hedeflerin okunduğu gün: dönemin son kayıtlı günü, kayıt yoksa istenen gün. Dönem içinde hedef
   * değiştiyse en son geçerli olan kullanılır; `target.valid_from` `date_from`'dan sonraysa değişmiştir.
   */
  target_date: string;
  /**
   * Dönem kalorisinin düşük güvenli kayıtlardan gelen kısmı: toplamın ne kadarı tahmine dayanıyor.
   * Kalorisi bilinen kayıt yoksa ikisi de null, toplam sıfırsa yüzde null.
   */
  low_confidence_energy: { amount: number | null; percent: number | null };
  nutrients: NutrientSummary[];
};

export function getSummary(db: Reader, input: z.input<typeof getSummaryInput> = {}, now = new Date()): Summary {
  const { period, date = dayOf(now, getProfile(db)) } = parseInput(getSummaryInput, input);
  const { date_from, date_to } = periodRange(period, date);
  const inPeriod = and(between(entries.day, date_from, date_to), isNull(entries.deleted_at));

  const { logged_days, entry_count, last_day } = db
    .select({ logged_days: countDistinct(entries.day), entry_count: count(), last_day: max(entries.day) })
    .from(entries)
    .where(inPeriod)
    .get() ?? { logged_days: 0, entry_count: 0, last_day: null };

  // Değeri bilinmeyen besinin satırı olmadığı için toplam ve sayım yalnızca bilinenleri kapsar.
  const totals = new Map(
    db
      .select({ key: entryNutrients.nutrient_key, total: sum(entryNutrients.amount).mapWith(Number), known: count() })
      .from(entryNutrients)
      .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
      .where(inPeriod)
      .groupBy(entryNutrients.nutrient_key)
      .all()
      .map((row) => [row.key, row]),
  );

  const energy = totals.get("energy")?.total ?? null;
  const uncertain =
    db
      .select({ energy: sum(entryNutrients.amount).mapWith(Number) })
      .from(entryNutrients)
      .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
      .where(and(inPeriod, eq(entries.confidence, "low"), eq(entryNutrients.nutrient_key, "energy")))
      .get()?.energy ?? 0;

  const target_date = last_day ?? date;
  const targets = targetsOn(db, target_date);

  return {
    period,
    date_from,
    date_to,
    logged_days,
    entry_count,
    target_date,
    low_confidence_energy: {
      amount: energy === null ? null : roundAmount(uncertain),
      percent: energy ? roundPercent((uncertain / energy) * 100) : null,
    },
    nutrients: listNutrients(db).map((nutrient) => {
      const data = totals.get(nutrient.key);
      const daily_average = data ? roundAmount(data.total / logged_days) : null;
      const target = targets.get(nutrient.key) ?? null;
      const comparable = daily_average !== null && target !== null;
      return {
        ...nutrient,
        total: data ? roundAmount(data.total) : null,
        daily_average,
        entries_with_data: data?.known ?? 0,
        target,
        target_percent: comparable ? roundPercent((daily_average / target.amount) * 100) : null,
        status: comparable ? statusOf(daily_average, target) : null,
      };
    }),
  };
}
