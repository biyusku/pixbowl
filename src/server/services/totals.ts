/**
 * Kayıtların toplanması ve hedefle karşılaştırılması. Özet de gün gün seri de buradan geçer; aynı günün
 * değeri, yüzdesi ve durumu iki yerde ayrı ayrı hesaplanmaz.
 */
import { asc, between, count, eq, isNull, sum } from "drizzle-orm";
import { mine, type UserTx } from "../db/user.ts";
import { entries, entryNutrients } from "../db/nutrition-schema.ts";
import type { Nutrient } from "./nutrients.ts";
import type { nutrientRounder } from "./round.ts";
import { compareToTarget, metRangeOf, type Status } from "./status.ts";
import type { Target } from "./targets.ts";
import { isWater } from "./water-nutrient.ts";

export type NutrientSummary = Nutrient & {
  /** Dönemin toplamı. Hiçbir kayıtta verisi yoksa null: bilinmiyor, sıfır değil. */
  total: number | null;
  /** Toplam, dönemdeki gün sayısına değil kayıtlı gün sayısına bölünür; suda su yazılmış gün sayısına. */
  daily_average: number | null;
  /**
   * Bu besinin değeri bilinen kayıt sayısı; `entry_count` ile karşılaştırılır. Suyun miktarı kayıtlardan gelmez, bilinmeyeni
   * yoktur: toplamı hiçbir yerde eksik görünmesin diye hep `entry_count`'a eşittir.
   */
  entries_with_data: number;
  /** Günlük hedef: dönemde `target_date`, seride o gün geçerli olan. Hedefsiz besinde null. */
  target: Target | null;
  /** Günlük ortalamanın hedefe oranı. Hedef ya da veri yoksa null. */
  target_percent: number | null;
  /** Günlük ortalamanın hedefe göre durumu. Hedef ya da veri yoksa null. */
  status: Status | null;
  /** `around` hedefte tamam sayılan aralık, hedefin yüzdesi olarak (uçlar dahil); öteki türlerde null. */
  met_range: { from: number; to: number } | null;
};

/** Tek günde hedefe kalan. Gösterilen toplamdan çıkarılır ki ikisi birlikte hep hedefi versin; aşıldıysa eksidir. */
export function remainingOf({ total, target }: Pick<NutrientSummary, "total" | "target">): number | null {
  // toPrecision ikili sayı artıklarını temizler: 2,3 - 2 = 0,2999999999999998.
  return total === null || target === null ? null : Number((target.amount - total).toPrecision(12));
}

/** Yuvarlanmamış toplamlar. `known`, besinin değeri bilinen kayıt sayısıdır. */
export type Totals = { entry_count: number; nutrients: Map<string, { total: number; known: number }> };

/** İçilen suyun toplamı (ml) ve su yazılmış gün sayısı. */
export type Drunk = { total: number; days: number };

/** Kullanıcının aralıktaki, silinmemiş kayıtları. İki uç da dahildir. */
export const loggedBetween = (user: UserTx, date_from: string, date_to: string) =>
  mine(entries, user, between(entries.day, date_from, date_to), isNull(entries.deleted_at));

/** Kaydı olan her günün toplamları, gün sırasıyla. Kaydı olmayan gün yoktur. */
export async function totalsByDay(user: UserTx, date_from: string, date_to: string): Promise<Map<string, Totals>> {
  const inRange = loggedBetween(user, date_from, date_to);
  const counts = await user.tx
    .select({ day: entries.day, entry_count: count() })
    .from(entries)
    .where(inRange)
    .groupBy(entries.day)
    .orderBy(asc(entries.day));
  const days = new Map(counts.map(({ day, entry_count }): [string, Totals] => [day, { entry_count, nutrients: new Map() }]));
  // Değeri bilinmeyen besinin satırı olmadığı için toplam ve sayım yalnızca bilinenleri kapsar.
  const rows = await user.tx
    .select({
      day: entries.day,
      key: entryNutrients.nutrient_key,
      total: sum(entryNutrients.amount).mapWith(Number),
      known: count(),
    })
    .from(entryNutrients)
    .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
    .where(inRange)
    .groupBy(entries.day, entryNutrients.nutrient_key);
  for (const { day, key, total, known } of rows) days.get(day)?.nutrients.set(key, { total, known });
  return days;
}

export function addUp(days: Iterable<Totals>): Totals {
  const all: Totals = { entry_count: 0, nutrients: new Map() };
  for (const { entry_count, nutrients } of days) {
    all.entry_count += entry_count;
    for (const [key, { total, known }] of nutrients) {
      const before = all.nutrients.get(key);
      all.nutrients.set(key, { total: (before?.total ?? 0) + total, known: (before?.known ?? 0) + known });
    }
  }
  return all;
}

/** Bir besinin toplamı ve günlük ortalaması, hedefle karşılaştırılmış. */
export function summarizeNutrient(
  nutrient: Nutrient,
  { totals, logged_days, drunk, target, round }: {
    totals: Totals;
    logged_days: number;
    drunk: Drunk;
    target: Target | null;
    round: ReturnType<typeof nutrientRounder>;
  },
): NutrientSummary {
  // Suyun kayıtlardaki eski değerleri toplanmaz, su tablosuyla iki kez sayılırdı.
  const own = isWater(nutrient);
  const food = own ? undefined : totals.nutrients.get(nutrient.key);
  const data = own && drunk.days > 0 ? drunk : food;
  // Tek günde ortalama toplamın kendisidir; ikinci bir yuvarlama farkı doğurmasın.
  const daily_average = data ? round(nutrient.key, data.total / (own ? drunk.days : logged_days)) : null;
  const comparison = daily_average !== null && target !== null ? compareToTarget(daily_average, target) : null;
  return {
    ...nutrient,
    total: data ? round(nutrient.key, data.total) : null,
    daily_average,
    entries_with_data: own ? totals.entry_count : (food?.known ?? 0),
    target,
    target_percent: comparison?.percent ?? null,
    status: comparison?.status ?? null,
    met_range: metRangeOf(target),
  };
}
