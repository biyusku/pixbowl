import { and, between, count, countDistinct, eq, isNull, sum } from "drizzle-orm";
import type * as z from "zod";
import type { Reader } from "../db/client.ts";
import { entries, entryNutrients } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { isoDate, oneOf, parseInput, strictObject } from "./input.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { PERIODS, type Period, periodRange } from "./period.ts";
import { getProfile } from "./profile.ts";
import { roundAmount } from "./round.ts";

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
};

export type Summary = {
  period: Period;
  date_from: string;
  date_to: string;
  /** Silinmemiş en az bir kaydı olan gün sayısı. */
  logged_days: number;
  entry_count: number;
  nutrients: NutrientSummary[];
};

export function getSummary(db: Reader, input: z.input<typeof getSummaryInput> = {}, now = new Date()): Summary {
  const { period, date = dayOf(now, getProfile(db)) } = parseInput(getSummaryInput, input);
  const { date_from, date_to } = periodRange(period, date);
  const inPeriod = and(between(entries.day, date_from, date_to), isNull(entries.deleted_at));

  const { logged_days, entry_count } = db
    .select({ logged_days: countDistinct(entries.day), entry_count: count() })
    .from(entries)
    .where(inPeriod)
    .get() ?? { logged_days: 0, entry_count: 0 };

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

  return {
    period,
    date_from,
    date_to,
    logged_days,
    entry_count,
    nutrients: listNutrients(db).map((nutrient) => {
      const data = totals.get(nutrient.key);
      return {
        ...nutrient,
        total: data ? roundAmount(data.total) : null,
        daily_average: data ? roundAmount(data.total / logged_days) : null,
        entries_with_data: data?.known ?? 0,
      };
    }),
  };
}
