import { and, count, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { entries, foodNutrients, foods, SOURCES } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { notFound, ServiceError, type Warning } from "./errors.ts";
import { notEmpty, oneOf, pageLimit, pageOffset, parseInput, positiveNumber, requiredText, rowId, sourceMeaning, strictObject } from "./input.ts";
import { knownValues, nutrientValues, unknownKeyProblems } from "./nutrient-values.ts";
import { nutrientKeyChecker } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { matchesWords, normalizeText } from "./text.ts";
import { unusualAmounts } from "./unusual.ts";
import { type WriteContext, write } from "./write.ts";

export type Food = typeof foods.$inferSelect & { nutrients_per_100g: Record<string, number> };

const ratio = "0'dan büyük, en fazla 1 olan sayı olmalı";
const aliasCount = "en fazla 30 metinden oluşan liste olmalı";
const foodFields = {
  name: requiredText(200),
  brand: requiredText(200).nullable(),
  aliases: z
    .array(requiredText(200), aliasCount)
    .max(30, aliasCount)
    .describe("Aramada adla birlikte bakılan başka adlar"),
  edible_ratio: z
    .number(ratio)
    .positive(ratio)
    .max(1, ratio)
    .nullable()
    .describe("Kabuklu tartılınca yenen pay, örnek 0.70. Bilinmiyorsa null"),
  default_portion_g: positiveNumber.nullable().describe("Olağan bir porsiyonun gramı"),
  source: oneOf(SOURCES).describe(sourceMeaning),
  verified: z.boolean("true ya da false olmalı").describe("Değerler kullanıcı tarafından doğrulandı mı"),
  nutrients_per_100g: nutrientValues.describe("100 gram yenebilir kısım başına değerler"),
};

export const createFoodInput = strictObject({
  ...foodFields,
  brand: foodFields.brand.default(null),
  aliases: foodFields.aliases.default([]),
  edible_ratio: foodFields.edible_ratio.default(null),
  default_portion_g: foodFields.default_portion_g.default(null),
  verified: foodFields.verified.default(false),
});

export const updateFoodInput = strictObject({ id: rowId, ...strictObject(foodFields).partial().shape }).refine(
  ({ id: _id, ...patch }) => notEmpty(patch),
  "id dışında en az bir alan içermeli",
);

/** Yiyecekleri besin değerleriyle okur. Sıra, verilen kimliklerin sırasıdır; olmayan kimlik atlanır. */
export function readFoods(db: Reader, ids: number[]): Food[] {
  const byId = new Map<number, Food>();
  for (const row of db.select().from(foods).where(inArray(foods.id, ids)).all()) {
    byId.set(row.id, { ...row, nutrients_per_100g: {} });
  }
  for (const { food_id, nutrient_key, amount } of db
    .select()
    .from(foodNutrients)
    .where(inArray(foodNutrients.food_id, ids))
    .all()) {
    const food = byId.get(food_id);
    if (food) food.nutrients_per_100g[nutrient_key] = amount;
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Aynı ad ve markayla ikinci satır çoğu zaman yanlışlıkladır; ama bazen bilerektir, o yüzden uyarı. */
function duplicateWarnings(db: Reader, food: Food): Warning[] {
  const identity = (item: { name: string; brand: string | null }) =>
    `${normalizeText(item.name)}|${normalizeText(item.brand ?? "")}`;
  return db
    .select({ id: foods.id, name: foods.name, brand: foods.brand })
    .from(foods)
    .all()
    .filter((other) => other.id !== food.id && identity(other) === identity(food))
    .map((other) => ({
      code: "duplicate_food",
      position: null,
      field: "name",
      received: food.name,
      message: `Kütüphanede aynı ad ve markayla başka bir yiyecek var: id ${other.id}`,
    }));
}

function amountWarnings(db: Reader, food: Food, now: Date): Warning[] {
  const day = dayOf(now, getProfile(db));
  return unusualAmounts(db, food.nutrients_per_100g, { day, grams: 100, field: "nutrients_per_100g" });
}

export type FoodResult = { food: Food; warnings: Warning[] };

function readFood(db: Reader, id: number): Food {
  const [food] = readFoods(db, [id]);
  if (!food) throw new Error(`Yiyecek okunamadı: ${id}`);
  return food;
}

export function createFood(db: Db, context: WriteContext, input: z.input<typeof createFoodInput>): FoodResult {
  const { nutrients_per_100g, ...fields } = parseInput(createFoodInput, input);
  return write(db, context, "create_food", input, ({ tx, now, record }) => {
    const problems = unknownKeyProblems(nutrientKeyChecker(tx), nutrients_per_100g, { field: "nutrients_per_100g" });
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    const { id } = tx.insert(foods).values(fields).returning({ id: foods.id }).get();
    for (const [nutrient_key, amount] of knownValues(nutrients_per_100g)) {
      tx.insert(foodNutrients).values({ food_id: id, nutrient_key, amount }).run();
    }
    const food = readFood(tx, id);
    record({ entity: "food", entity_id: String(id), action: "create", before: null, after: food });
    return { food, warnings: [...duplicateWarnings(tx, food), ...amountWarnings(tx, food, now)] };
  });
}

/**
 * Yalnızca verilen alanlar değişir. Besinlerde de yalnızca verilen anahtarlar değişir; null o değeri
 * "bilinmiyor" yapar. Eş adlar listesi bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.
 */
export function updateFood(db: Db, context: WriteContext, input: z.input<typeof updateFoodInput>): FoodResult {
  const { id, nutrients_per_100g = {}, ...fields } = parseInput(updateFoodInput, input);
  return write(db, context, "update_food", input, ({ tx, now, record }) => {
    const [before] = readFoods(tx, [id]);
    if (!before) throw notFound("yiyecek", "id", id);
    const problems = unknownKeyProblems(nutrientKeyChecker(tx), nutrients_per_100g, { field: "nutrients_per_100g" });
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    if (notEmpty(fields)) tx.update(foods).set(fields).where(eq(foods.id, id)).run();
    for (const [nutrient_key, amount] of Object.entries(nutrients_per_100g)) {
      const row = and(eq(foodNutrients.food_id, id), eq(foodNutrients.nutrient_key, nutrient_key));
      tx.delete(foodNutrients).where(row).run();
      if (amount !== null) tx.insert(foodNutrients).values({ food_id: id, nutrient_key, amount }).run();
    }
    const food = readFood(tx, id);
    record({ entity: "food", entity_id: String(id), action: "update", before, after: food });
    const renamed = food.name !== before.name || food.brand !== before.brand;
    const known = new Set(amountWarnings(tx, before, now).map((warning) => warning.message));
    const amounts = amountWarnings(tx, food, now).filter((warning) => !known.has(warning.message));
    return { food, warnings: [...(renamed ? duplicateWarnings(tx, food) : []), ...amounts] };
  });
}

export const searchFoodsInput = strictObject({
  query: z.string("metin olmalı").optional().describe("Ad, eş ad ya da marka; parçası da yeter. Verilmezse hepsi"),
  limit: pageLimit,
  offset: pageOffset,
});

/** Kullanım puanında bir kaydın ağırlığı bu kadar günde yarıya iner. */
const USE_HALF_LIFE_DAYS = 7;
/** Bundan eski kayıtların ağırlığı binde birin altındadır, okunmaz. */
const USE_WINDOW_DAYS = 70;

const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/**
 * Yiyeceğin ne kadar son ve ne kadar sık kullanıldığı: silinmemiş her kaydı, yaşının yarılanma süresine
 * göre azalan bir ağırlıkla sayar. Dün bir kez yenen (0,9) üç hafta önce üç kez yenenden (0,4) öne
 * geçer; geçen hafta her gün yenen (yaklaşık 5) ikisinden de öndedir. Hiç kullanılmamış yiyecek 0'dır.
 */
function usageScores(db: Reader, today: string): Map<number, number> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - USE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const scores = new Map<number, number>();
  const rows = db
    .select({ food_id: entries.food_id, day: entries.day, uses: count() })
    .from(entries)
    .where(and(isNotNull(entries.food_id), isNull(entries.deleted_at), gte(entries.day, from)))
    .groupBy(entries.food_id, entries.day)
    .all();
  for (const { food_id, day, uses } of rows) {
    if (food_id === null) continue;
    const age = Math.max(0, daysBetween(day, today));
    scores.set(food_id, (scores.get(food_id) ?? 0) + uses * 0.5 ** (age / USE_HALF_LIFE_DAYS));
  }
  return scores;
}

/**
 * Yazım farkını hoş görür ama tahmin yürütmez: aranan bütün sözcükler adda, eş adlarda ya da markada
 * geçmiyorsa sonuç yoktur. Kişisel kütüphane birkaç yüz satır olduğu için eşleşme bellekte yapılır.
 *
 * Sıra: adı aranan metne tam eşit olan, sonra son ve sık kullanılan, sonra alfabetik. Metin yoksa
 * ilk sırada her gün yenenler durur; ekleme penceresi bu sırayla açılır.
 */
export function searchFoods(
  db: Reader,
  input: z.input<typeof searchFoodsInput> = {},
  now = new Date(),
): { foods: Food[]; total: number } {
  const { query, limit, offset } = parseInput(searchFoodsInput, input);
  const wanted = query === undefined ? undefined : normalizeText(query);
  if (wanted === "") return { foods: [], total: 0 };

  const matches = db
    .select({ id: foods.id, name: foods.name, brand: foods.brand, aliases: foods.aliases })
    .from(foods)
    .all()
    .map(({ id, name, brand, aliases }) => {
      const names = [name, ...aliases].map(normalizeText);
      return { id, name, names, text: [...names, normalizeText(brand ?? "")].join(" ") };
    })
    .filter(({ text }) => wanted === undefined || matchesWords(wanted, text));
  const scores = usageScores(db, dayOf(now, getProfile(db)));
  const score = (id: number) => scores.get(id) ?? 0;
  matches.sort((a, b) => {
    const exact = wanted === undefined ? 0 : Number(b.names.includes(wanted)) - Number(a.names.includes(wanted));
    return exact || score(b.id) - score(a.id) || a.name.localeCompare(b.name, "tr") || a.id - b.id;
  });
  const page = matches.slice(offset, offset + limit).map(({ id }) => id);
  return { foods: readFoods(db, page), total: matches.length };
}
