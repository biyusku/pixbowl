import { and, count, eq, sum } from "drizzle-orm";
import type * as z from "zod";
import { read, type UserData } from "../db/user.ts";
import { entries, entryNutrients, MEALS } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { isoDate, oneOf, parseInput, strictObject } from "./input.ts";
import { listNutrients, nutrientKeys, pickNutrients } from "./nutrients.ts";
import { PERIODS, type Period, periodRange } from "./period.ts";
import { getProfile } from "./profile.ts";
import { nutrientRounder, roundPercent } from "./round.ts";
import { readTargets } from "./targets.ts";
import { addUp, loggedBetween, type NutrientSummary, summarizeNutrient, totalsByDay } from "./totals.ts";
import { addUpWater, type DayWater, drunkByDay, readDayWater, totalOf } from "./water.ts";

export const getSummaryInput = strictObject({
  period: oneOf(PERIODS).default("day").describe("day: gün, week: pazartesi başlayan hafta, month: takvim ayı"),
  date: isoDate.optional().describe("Dönemin içindeki herhangi bir gün. Verilmezse bugün"),
  nutrient_keys: nutrientKeys,
});

export type Summary = {
  period: Period;
  date_from: string;
  date_to: string;
  /** Silinmemiş en az bir kaydı olan gün sayısı. Yalnızca su yazılmış gün sayılmaz. */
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
  /** Günün su kayıtları; haftada ve ayda null. */
  water: DayWater | null;
};

export type MealSummary = {
  meal: (typeof MEALS)[number];
  entry_count: number;
  energy: number | null;
  energy_entries_with_data: number;
};

export async function getSummary(user: UserData, input: z.input<typeof getSummaryInput> = {}, now = new Date()): Promise<Summary> {
  return read(user, async (user) => {
    const { period, date = dayOf(now, await getProfile(user)), nutrient_keys } = parseInput(getSummaryInput, input);
    const nutrients = await pickNutrients(user.tx, nutrient_keys);
    const { date_from, date_to } = periodRange(period, date);
    const inPeriod = loggedBetween(user, date_from, date_to);

    const days = await totalsByDay(user, date_from, date_to);
    const logged_days = days.size;
    const totals = addUp(days.values());
    const { entry_count } = totals;
    const water = period === "day" ? await readDayWater(user, date) : null;
    const drunk = water ? totalOf(water.drinks) : addUpWater((await drunkByDay(user, date_from, date_to)).values());

    const energy = totals.nutrients.get("energy")?.total ?? null;
    const [low] = await user.tx
      .select({ energy: sum(entryNutrients.amount).mapWith(Number) })
      .from(entryNutrients)
      .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
      .where(and(inPeriod, eq(entries.confidence, "low"), eq(entryNutrients.nutrient_key, "energy")));
    const uncertain = low?.energy ?? 0;

    const counts = await user.tx.select({ meal: entries.meal, entry_count: count() }).from(entries).where(inPeriod).groupBy(entries.meal);
    const mealCounts = new Map(counts.map(({ meal, entry_count }) => [meal, entry_count]));
    const energies = await user.tx
      .select({ meal: entries.meal, total: sum(entryNutrients.amount).mapWith(Number), known: count() })
      .from(entryNutrients)
      .innerJoin(entries, eq(entries.id, entryNutrients.entry_id))
      .where(and(inPeriod, eq(entryNutrients.nutrient_key, "energy")))
      .groupBy(entries.meal);
    const mealEnergy = new Map(energies.map((row) => [row.meal, row]));

    const target_date = [...days.keys()].at(-1) ?? date;
    const targets = (await readTargets(user))(target_date);
    const round = nutrientRounder(await listNutrients(user.tx));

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
      nutrients: nutrients.map((nutrient) =>
        summarizeNutrient(nutrient, { totals, logged_days, drunk, target: targets.get(nutrient.key) ?? null, round }),
      ),
      meals: MEALS.flatMap((meal) => {
        const entry_count = mealCounts.get(meal);
        if (entry_count === undefined) return [];
        const energy = mealEnergy.get(meal);
        return [{ meal, entry_count, energy: energy ? round("energy", energy.total) : null, energy_entries_with_data: energy?.known ?? 0 }];
      }),
      water,
    };
  });
}
