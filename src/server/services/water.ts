/** İçilen su: yazma, silme, geri getirme ve günün su kayıtları. Toplamı `water` besininin satırına girer (totals.ts). */
import { between, desc, eq, inArray, isNull, sum } from "drizzle-orm";
import * as z from "zod";
import { MAX_DRINK_ML, water } from "../db/nutrition-schema.ts";
import { mine, type UserDb, type UserTx, withoutOwner } from "../db/user.ts";
import { requireRoom } from "./capacity.ts";
import { dayOf } from "./day.ts";
import { collectFailures, notFound, type Problem, problem, ServiceError, type Warning } from "./errors.ts";
import { isoDate, parseInput, rowId, strictObject } from "./input.ts";
import { listNutrients } from "./nutrients.ts";
import { dayProblems, dayWarnings, inTimeOrder, moment, placeInTime, type TimeField } from "./placement.ts";
import { getProfile } from "./profile.ts";
import { nutrientRounder } from "./round.ts";
import { readTargets } from "./targets.ts";
import { type Drunk, type NutrientSummary, summarizeNutrient } from "./totals.ts";
import { isWater } from "./water-nutrient.ts";
import { type WriteContext, write } from "./write.ts";

export type Drink = Omit<typeof water.$inferSelect, "user_id">;

const amount = `1 ile ${MAX_DRINK_ML} arasında tam sayı olmalı`;
export const drinkInput = strictObject({
  amount_ml: z.int(amount).min(1, amount).max(MAX_DRINK_ML, amount).describe("ml"),
  drunk_at: moment.optional().describe("İçildiği zaman, log_entries'teki eaten_at gibi. Verilmezse şimdi"),
  day: isoDate.optional().describe("log_entries'teki gibi"),
});
const drinkCount = "1 ile 20 arasında su kaydı içeren liste olmalı";
const idCount = "1 ile 20 arasında kimlik içeren liste olmalı";
export const logWaterInput = strictObject({
  drinks: z.array(drinkInput, drinkCount).min(1, drinkCount).max(20, drinkCount).optional().describe("Eklenecek su"),
  remove: z.array(rowId, idCount).min(1, idCount).max(20, idCount).optional().describe("Silinecek su kayıtlarının kimlikleri"),
}).refine(({ drinks, remove }) => drinks || remove, { path: ["drinks"], message: "ya da remove verilmeli" });

const DRUNK: TimeField = { field: "drunk_at", done: "içildiği" };

/** Karttaki düğmenin, siteden hiç su eklenmemişken eklediği miktar: bir su bardağı. */
const GLASS_ML = 250;

/** Günün su kayıtları ve karttaki düğmenin ekleyeceği miktar. */
export type DayWater = { drinks: Drink[]; next_amount_ml: number };

/** Miktar kişinin siteden en son eklediğidir; silinen de asistanın yazdığı da sayılmaz. */
async function nextAmount(user: UserTx): Promise<number> {
  const [last] = await user.tx
    .select({ amount_ml: water.amount_ml })
    .from(water)
    .where(mine(water, user, eq(water.created_by, "manual"), isNull(water.deleted_at)))
    .orderBy(desc(water.id))
    .limit(1);
  return last?.amount_ml ?? GLASS_ML;
}

async function drinksOn(user: UserTx, days: string[]): Promise<Drink[]> {
  const rows = await user.tx.select(withoutOwner(water)).from(water).where(mine(water, user, inArray(water.day, days), isNull(water.deleted_at)));
  return rows.sort((a, b) => inTimeOrder({ id: a.id, at: a.drunk_at }, { id: b.id, at: b.drunk_at }));
}

export const readDayWater = async (user: UserTx, day: string): Promise<DayWater> => ({ drinks: await drinksOn(user, [day]), next_amount_ml: await nextAmount(user) });

/** Verilen kimliklerin satırları, silinmişler de; olmayan ve başkasının olan atlanır. */
export const readDrinks = (user: UserTx, ids: number[]): Promise<Drink[]> =>
  user.tx.select(withoutOwner(water)).from(water).where(mine(water, user, inArray(water.id, ids))).orderBy(water.day, water.id);

/** Su yazılmış her günün toplamı. Su yazılmamış gün yoktur. */
export async function drunkByDay(user: UserTx, date_from: string, date_to: string): Promise<Map<string, number>> {
  const rows = await user.tx
    .select({ day: water.day, total: sum(water.amount_ml).mapWith(Number) })
    .from(water)
    .where(mine(water, user, between(water.day, date_from, date_to), isNull(water.deleted_at)))
    .groupBy(water.day);
  return new Map(rows.map(({ day, total }) => [day, total]));
}

/** Günlerin toplamı; ortalama bu günlere bölünür. */
export function addUpWater(totals: Iterable<number>): Drunk {
  const list = [...totals];
  return { total: list.reduce((sum, ml) => sum + ml, 0), days: list.length };
}
export const totalOf = (drinks: Drink[]): Drunk => addUpWater(drinks.length > 0 ? [drinks.reduce((sum, { amount_ml }) => sum + amount_ml, 0)] : []);

/** Bir günün suyu, yazmadan sonra: hedefiyle karşılaştırılmış toplamı ve kayıtları. */
export type WaterDay = DayWater & {
  date: string;
  nutrient: Pick<NutrientSummary, "key" | "unit" | "total" | "daily_average" | "target" | "target_percent" | "status" | "met_range">;
};

async function readWaterDays(user: UserTx, days: string[]): Promise<WaterDay[]> {
  const dates = [...new Set(days)].sort();
  const drinks = await drinksOn(user, dates);
  const next_amount_ml = await nextAmount(user);
  const nutrients = await listNutrients(user.tx);
  const nutrient = nutrients.find(isWater);
  if (!nutrient) throw new Error("Besin listesinde su yok");
  const targetsOn = await readTargets(user);
  const round = nutrientRounder(nutrients);
  return dates.map((date) => {
    const own = drinks.filter(({ day }) => day === date);
    const { key, unit, total, daily_average, target, target_percent, status, met_range } = summarizeNutrient(nutrient, {
      totals: { entry_count: 0, nutrients: new Map() },
      logged_days: 0,
      drunk: totalOf(own),
      target: targetsOn(date).get(nutrient.key) ?? null,
      round,
    });
    return { date, nutrient: { key, unit, total, daily_average, target, target_percent, status, met_range }, drinks: own, next_amount_ml };
  });
}

export type WaterResult = { added: Drink[]; removed: Drink[]; days: WaterDay[]; warnings: Warning[] };

/** Silinebilir durumda değilse nedeni. Başkasının kaydı olmayan kayıttır. */
function notRemovable(drink: Drink | undefined, at: { position?: number; field: string; received: number }): ServiceError | undefined {
  if (!drink) return notFound("su kaydı", at.field, at.received, at.position);
  if (drink.deleted_at === null) return undefined;
  return new ServiceError("conflict", [problem({ ...at, expected: "silinmemiş bir su kaydı olmalı; bu kayıt zaten silinmiş" })]);
}

async function setDeletedAt(user: UserTx, drinks: Drink[], deleted_at: string | null): Promise<Drink[]> {
  if (drinks.length > 0) await user.tx.update(water).set({ deleted_at }).where(mine(water, user, inArray(water.id, drinks.map(({ id }) => id))));
  return drinks.map((drink) => ({ ...drink, deleted_at }));
}

const change = (action: "create" | "delete" | "restore", before: Drink | null, after: Drink) => ({
  entity: "water" as const,
  entity_id: String(after.id),
  action,
  before,
  after,
});

/** Su ekler ve siler; hepsi ya da hiçbiri. Bütün sorunlar birlikte söylenir. */
export async function logWater(user: UserDb, context: WriteContext, input: z.input<typeof logWaterInput>): Promise<WaterResult> {
  const { drinks = [], remove = [] } = parseInput(logWaterInput, input);
  return write(user, context, "log_water", input, async ({ user, now, actor, record }) => {
    await requireRoom(user, "water", drinks.length);
    const settings = await getProfile(user);
    const today = dayOf(now, settings);
    const found = new Map((await readDrinks(user, remove)).map((drink) => [drink.id, drink]));

    const placed = drinks.map(({ amount_ml, drunk_at, day }) => {
      // Yalnızca gün verildiyse saat bilinmiyordur; ikisi de verilmediyse su şimdi içilmiştir.
      const at = drunk_at ?? day ?? now.toISOString();
      return { amount_ml, sent: { at: drunk_at, day }, place: placeInTime(at, settings, day) };
    });
    const check = (problems: Problem[]) => {
      if (problems.length > 0) throw new ServiceError("invalid_input", problems);
    };
    collectFailures(
      [
        ...placed.map(({ place, sent }, index) => () => check(dayProblems(place, sent, { ...DRUNK, settings, today, position: index + 1 }))),
        ...remove.map((id, index) => () => {
          const at = { position: index + 1, field: "remove", received: id };
          if (remove.indexOf(id) < index) check([problem({ ...at, expected: "listede bir kez geçmeli" })]);
          const failure = notRemovable(found.get(id), at);
          if (failure) throw failure;
        }),
      ],
      (run) => run(),
    );

    const rows = placed.map(({ amount_ml, place }) => ({ user_id: user.userId, day: place.day, drunk_at: place.at, amount_ml, created_by: actor }));
    const added = rows.length > 0 ? await user.tx.insert(water).values(rows).returning(withoutOwner(water)) : [];
    // Numaralar listedeki sırayla verilir; küçükten büyüğe dizilince girdinin sırasıdır.
    added.sort((a, b) => a.id - b.id);
    const before = remove.flatMap((id) => found.get(id) ?? []);
    const removed = await setDeletedAt(user, before, now.toISOString());
    await record(...added.map((drink) => change("create", null, drink)), ...removed.map((drink, index) => change("delete", before[index] ?? null, drink)));
    return {
      added,
      removed,
      days: await readWaterDays(user, [...added, ...removed].map(({ day }) => day)),
      warnings: placed.flatMap(({ place }, index) => dayWarnings(place, { ...DRUNK, today, position: index + 1 })),
    };
  });
}

export const drinkIdInput = strictObject({ id: rowId });
type DrinkId = z.input<typeof drinkIdInput>;

/** Yumuşak siler: toplamdan ve listeden düşer, veritabanında kalır. */
export async function deleteWater(user: UserDb, context: WriteContext, input: DrinkId): Promise<WaterResult> {
  const { id } = parseInput(drinkIdInput, input);
  return write(user, context, "delete_water", input, async ({ user, now, record }) => {
    const [before] = await readDrinks(user, [id]);
    const failure = notRemovable(before, { field: "id", received: id });
    if (failure || !before) throw failure;
    const removed = await setDeletedAt(user, [before], now.toISOString());
    await record(...removed.map((after) => change("delete", before, after)));
    return { added: [], removed, days: await readWaterDays(user, [before.day]), warnings: [] };
  });
}

export async function restoreWater(user: UserDb, context: WriteContext, input: DrinkId): Promise<WaterResult> {
  const { id } = parseInput(drinkIdInput, input);
  return write(user, context, "restore_water", input, async ({ user, record }) => {
    const [before] = await readDrinks(user, [id]);
    if (!before) throw notFound("su kaydı", "id", id);
    if (before.deleted_at === null) throw new ServiceError("conflict", [problem({ field: "id", received: id, expected: "silinmiş bir su kaydı olmalı" })]);
    const added = await setDeletedAt(user, [before], null);
    await record(...added.map((after) => change("restore", before, after)));
    return { added, removed: [], days: await readWaterDays(user, [before.day]), warnings: [] };
  });
}
