import { and, between, count, countDistinct, eq, isNull, max, sum } from "drizzle-orm";
import * as z from "zod";
import type { Reader } from "../db/client.ts";
import { entries, entryNutrients, MEALS } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { type Problem, ServiceError } from "./errors.ts";
import { isoDate, oneOf, parseInput, strictObject } from "./input.ts";
import { listNutrients, type Nutrient, nutrientKeyChecker } from "./nutrients.ts";
import { PERIODS, type Period, periodRange } from "./period.ts";
import { getProfile } from "./profile.ts";
import { nutrientRounder, roundPercent } from "./round.ts";
import { compareToTarget, metRangeOf, type Status } from "./status.ts";
import { type Target, targetsOn } from "./targets.ts";

const keyList = "1 ile 100 arasında besin anahtarı içeren liste olmalı";
export const getSummaryInput = strictObject({
  period: oneOf(PERIODS).default("day").describe("day: gün, week: pazartesi başlayan hafta, month: takvim ayı"),
  date: isoDate.optional().describe("Dönemin içindeki herhangi bir gün. Verilmezse bugün"),
  nutrient_keys: z
    .array(z.string("besin anahtarı olmalı"), keyList)
    .min(1, keyList)
    .max(100, keyList)
    .optional()
    .describe('Yalnızca bu besinler, örnek: ["energy", "protein"]. Verilmezse hepsi'),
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
  /** `around` hedefte tamam sayılan aralık, hedefin yüzdesi olarak (uçlar dahil); öteki türlerde null. */
  met_range: { from: number; to: number } | null;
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
  /**
   * Kaydı olan öğünler, öğün sırasıyla, kalori toplamlarıyla. Site öğün başlığında bunu gösterir,
   * kendisi toplamaz. Öğünde kalorisi bilinen kayıt yoksa `energy` null; `energy_entries_with_data`
   * `entry_count`'tan küçükse toplam eksiktir.
   */
  meals: MealSummary[];
};

export type MealSummary = {
  meal: (typeof MEALS)[number];
  entry_count: number;
  energy: number | null;
  energy_entries_with_data: number;
};

export function getSummary(db: Reader, input: z.input<typeof getSummaryInput> = {}, now = new Date()): Summary {
  const { period, date = dayOf(now, getProfile(db)), nutrient_keys } = parseInput(getSummaryInput, input);
  const checkKey = nutrientKeyChecker(db);
  const problems = (nutrient_keys ?? []).flatMap((key, index): Problem[] => {
    const unknown = checkKey(key, { field: `nutrient_keys.${index}`, received: key });
    return unknown ? [unknown] : [];
  });
  if (problems.length > 0) throw new ServiceError("invalid_input", problems);
  const all = listNutrients(db);
  const nutrients = all.filter(({ key }) => nutrient_keys === undefined || nutrient_keys.includes(key));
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

  const mealCounts = new Map(
    db.select({ meal: entries.meal, entry_count: count() }).from(entries).where(inPeriod).groupBy(entries.meal).all()
      .map(({ meal, entry_count }) => [meal, entry_count]),
  );
  const mealEnergy = new Map(
    db
      .select({ meal: entries.meal, total: sum(entryNutrients.amount).mapWith(Number), known: count() })
      .from(entryNutrients)
      .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
      .where(and(inPeriod, eq(entryNutrients.nutrient_key, "energy")))
      .groupBy(entries.meal)
      .all()
      .map((row) => [row.meal, row]),
  );

  const target_date = last_day ?? date;
  const targets = targetsOn(db, target_date);
  const round = nutrientRounder(all);

  return {
    period,
    date_from,
    date_to,
    logged_days,
    entry_count,
    target_date,
    low_confidence_energy: {
      amount: energy === null ? null : round("energy", uncertain),
      percent: energy ? roundPercent((uncertain / energy) * 100) : null,
    },
    nutrients: nutrients.map((nutrient) => {
      const data = totals.get(nutrient.key);
      const total = data ? round(nutrient.key, data.total) : null;
      // Tek günde ortalama toplamın kendisidir; ikinci bir yuvarlama farkı doğurmasın.
      const daily_average = data ? round(nutrient.key, data.total / logged_days) : null;
      const target = targets.get(nutrient.key) ?? null;
      const comparison = daily_average !== null && target !== null ? compareToTarget(daily_average, target) : null;
      return {
        ...nutrient,
        total,
        daily_average,
        entries_with_data: data?.known ?? 0,
        target,
        target_percent: comparison?.percent ?? null,
        status: comparison?.status ?? null,
        met_range: metRangeOf(target),
      };
    }),
    meals: MEALS.flatMap((meal) => {
      const entry_count = mealCounts.get(meal);
      if (entry_count === undefined) return [];
      const energy = mealEnergy.get(meal);
      return [{ meal, entry_count, energy: energy ? round("energy", energy.total) : null, energy_entries_with_data: energy?.known ?? 0 }];
    }),
  };
}
