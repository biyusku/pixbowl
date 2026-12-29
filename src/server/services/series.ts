import type * as z from "zod";
import { read, type UserData } from "../db/user.ts";
import { problem, ServiceError } from "./errors.ts";
import { isoDate, notBefore, parseInput, strictObject } from "./input.ts";
import { listNutrients, type Nutrient, nutrientKeys, pickNutrients } from "./nutrients.ts";
import { daysInRange } from "./period.ts";
import { nutrientRounder } from "./round.ts";
import { readTargets } from "./targets.ts";
import { type NutrientSummary, summarizeNutrient, type Totals, totalsByDay } from "./totals.ts";
import { addUpWater, drunkByDay } from "./water.ts";

/** Art arda gelen üç ay en çok 92 gündür; Ay sayfası da 90 günlük eğilim de sığar. */
export const MAX_SERIES_DAYS = 92;

export const getSeriesInput = strictObject({
  date_from: isoDate.describe("İlk gün, dahil"),
  date_to: isoDate.describe("Son gün, dahil"),
  nutrient_keys: nutrientKeys,
}).refine(({ date_from, date_to }) => date_from <= date_to, notBefore);

/** Günün bir besini. Adı ve birimi her gün yinelenmesin diye serinin başındaki `nutrients` listesindedir. */
export type DayValue = Omit<NutrientSummary, Exclude<keyof Nutrient, "key"> | "daily_average">;

export type Series = {
  date_from: string;
  date_to: string;
  nutrients: Nutrient[];
  /**
   * Aralıktaki her gün, kaydı olmayanlar da. Üç hal ayrıdır: `entry_count` 0 ise günün kaydı yoktur;
   * `total` null ise kaydı vardır ama besinin verisi yoktur; `entries_with_data` `entry_count`'tan
   * küçükse toplam eksiktir. Su kayıtlardan bağımsızdır: `entry_count` 0 iken de toplamı olabilir. `values`, `nutrients` ile aynı sıradadır.
   */
  days: { date: string; entry_count: number; values: DayValue[] }[];
};

/**
 * Gün gün değerler. Her gün, o günün `getSummary` sonucuyla aynıdır: kendi gününde geçerli hedefle
 * karşılaştırılır, aralığın son hedefiyle değil.
 */
export async function getSeries(user: UserData, input: z.input<typeof getSeriesInput>): Promise<Series> {
  const { date_from, date_to, nutrient_keys } = parseInput(getSeriesInput, input);
  const dates = daysInRange(date_from, date_to);
  if (dates.length > MAX_SERIES_DAYS) {
    const expected = `ile date_from arası en fazla ${MAX_SERIES_DAYS} gün olmalı, istenen ${dates.length} gün`;
    throw new ServiceError("invalid_input", [problem({ field: "date_to", received: date_to, expected })]);
  }
  return read(user, async (user) => {
    const nutrients = await pickNutrients(user.tx, nutrient_keys);
    const round = nutrientRounder(await listNutrients(user.tx));
    const logged = await totalsByDay(user, date_from, date_to);
    const drunk = await drunkByDay(user, date_from, date_to);
    const targetsOn = await readTargets(user);

    return {
      date_from,
      date_to,
      nutrients,
      days: dates.map((date) => {
        const totals: Totals = logged.get(date) ?? { entry_count: 0, nutrients: new Map() };
        const ml = drunk.get(date);
        const targets = targetsOn(date);
        const values = nutrients.map((nutrient) => {
          const target = targets.get(nutrient.key) ?? null;
          const { name: _n, unit: _u, group: _g, decimals: _d, daily_average: _a, ...value } = summarizeNutrient(nutrient, {
            totals,
            logged_days: 1,
            drunk: addUpWater(ml === undefined ? [] : [ml]),
            target,
            round,
          });
          return value;
        });
        return { date, entry_count: totals.entry_count, values };
      }),
    };
  });
}
