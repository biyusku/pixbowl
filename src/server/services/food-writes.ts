import { asc, inArray } from "drizzle-orm";
import * as z from "zod";
import { foodNutrients, foods, SOURCES } from "../db/nutrition-schema.ts";
import { mine, type UserDb, type UserTx } from "../db/user.ts";
import { requireRoom } from "./capacity.ts";
import { dayOf } from "./day.ts";
import { type Entry, readEntries } from "./entries.ts";
import { collectFailures, notFound, positionPrefix, problem, ServiceError, type Warning } from "./errors.ts";
import { type Food, readFoods } from "./foods.ts";
import { MAX_AMOUNT, notEmpty, oneOf, parseInput, positiveNumber, requiredText, rowId, strictObject } from "./input.ts";
import { knownValues, type NutrientValues, nutrientValues, unknownKeyProblems } from "./nutrient-values.ts";
import { type KeyChecker, listNutrients, writtenKeyChecker } from "./nutrients.ts";
import { overwriteRows } from "./overwrite.ts";
import { getProfile } from "./profile.ts";
import { normalizeText } from "./text.ts";
import { type Measures, readMeasures, unusualAmounts } from "./unusual.ts";
import { withoutWater } from "./water-nutrient.ts";
import { type WriteContext, write } from "./write.ts";

const ratio = "0'dan büyük, en fazla 1 olan sayı olmalı";
const aliasCount = "en fazla 30 metinden oluşan liste olmalı";
const sourceCount = "1 ile 30 arasında kayıt kimliği içeren liste olmalı";

/** Bir değerin geldiği üç yol; yeni yiyecekte tam biri verilir. */
const VALUE_FIELDS = ["nutrients_per_100g", "nutrients_per_portion", "from_entries"] as const;

const foodInput = strictObject({
  id: rowId.optional().describe("Düzeltilecek yiyecek. Verilmezse yeni eklenir"),
  name: requiredText(200).optional(),
  brand: requiredText(200).nullable().optional(),
  aliases: z.array(requiredText(200), aliasCount).max(30, aliasCount).optional().describe("Aramada bakılan başka adlar"),
  edible_ratio: z.number(ratio).positive(ratio).max(1, ratio).nullable().optional().describe("Kabuğu, çekirdeği ya da kemiğiyle tartılınca yenen pay, örnek 0.70. Bilinmiyorsa verilmez"),
  default_portion_g: positiveNumber.nullable().optional().describe("Bir porsiyonun (tabletin) yenen gramı"),
  source: oneOf(SOURCES).optional().describe("Değerlerin kaynağı, log_entries'teki gibi"),
  verified: z.boolean("true ya da false olmalı").optional().describe("Değerleri kullanıcı doğruladı mı"),
  nutrients_per_100g: nutrientValues.optional().describe("Yenebilir 100 gramın değerleri"),
  nutrients_per_portion: nutrientValues.optional().describe("Bir porsiyonun değerleri"),
  from_entries: z.array(rowId, sourceCount).min(1, sourceCount).max(30, sourceCount).optional().describe("Yalnızca yeni yiyecekte: kayıtların kimlikleri"),
  portions: positiveNumber.optional().describe("Yalnızca from_entries ile: kayıtların toplamı kaç porsiyondu. Verilmezse 1"),
  removed: z.boolean("true ya da false olmalı").optional().describe("true kütüphaneden çıkarır, eski kayıtlar durur; false geri getirir. id ile verilir"),
}).superRefine(({ id, removed, ...fields }, ctx) => {
  const reject = (field: string, message: string) => ctx.addIssue({ code: "custom", path: field ? [field] : [], message });
  if (removed !== undefined) {
    if (id === undefined) reject("id", "removed ile birlikte verilmeli");
    if (notEmpty(fields)) reject("removed", "yalnızca id ile verilmeli, başka alanla birlikte verilmemeli");
    return;
  }
  const [first, ...others] = VALUE_FIELDS.filter((field) => fields[field] !== undefined);
  for (const other of others) reject(other, `${first} ile birlikte verilmemeli: değerler tek yoldan gelir`);
  if (fields.portions !== undefined && !fields.from_entries) reject("portions", "yalnızca from_entries ile verilmeli");
  if (id !== undefined) {
    if (!notEmpty(fields)) reject("", "id dışında en az bir alan içermeli");
    if (fields.from_entries) reject("from_entries", "yalnızca yeni yiyecekte verilmeli, id ile birlikte verilmemeli");
    return;
  }
  if (!first) reject("nutrients_per_100g", "ya da nutrients_per_portion ya da from_entries verilmeli: yeni yiyeceğin değerleri bunlardan biriyle gelir");
  if (fields.name === undefined && fields.from_entries?.length !== 1) {
    reject("name", fields.from_entries ? "verilmeli: birden çok kayıttan yapılan yiyeceğin adı kayıtlardan bulunamaz" : "yeni yiyecekte verilmeli");
  }
  if (fields.source === undefined && !fields.from_entries) reject("source", `yeni yiyecekte verilmeli, şunlardan biri: ${SOURCES.join(", ")}`);
  if (fields.from_entries && new Set(fields.from_entries).size < fields.from_entries.length) reject("from_entries", "aynı kaydı iki kez içermemeli");
});
type FoodInput = z.output<typeof foodInput>;

const foodCount = "1 ile 50 arasında yiyecek içeren liste olmalı";
export const upsertFoodsInput = strictObject({
  foods: z.array(foodInput, foodCount).min(1, foodCount).max(50, foodCount),
});

/** Yazılan yiyecek. Kayıtlardan yapıldıysa ve bir besin hepsinde bilinmiyorsa o besin bilinmiyor kalır, adı burada yazar. */
export type WrittenFood = Food & { incomplete_nutrients?: string[] };
export type FoodsResult = { foods: WrittenFood[]; warnings: Warning[] };

/** 100 gramda en küçük birimle (mcg) bile bundan fazlası olamaz: 100 g = 10^8 mcg. */
const MAX_PER_100G = 1e8;

type NewFood = Omit<Food, "id">;
type Planned = { after: NewFood; incomplete?: string[] };

/** Bir porsiyonun değerleri 100 grama çevrilir: kütüphanede tek biçim vardır. */
function perHundred(values: [key: string, amount: number][], portion: number): Record<string, number> {
  return Object.fromEntries(values.map(([key, amount]) => [key, (amount * 100) / portion]));
}

type Rules = { checkKey: KeyChecker; position: number | null; entries: Map<number, Entry>; keys: string[] };

/** Verilen besinlerin 100 gramdaki hali; `null` bilinmiyor demektir. */
function givenValues(item: FoodInput, portion: number | null, { checkKey, position }: Rules): NutrientValues {
  const field = item.nutrients_per_portion ? "nutrients_per_portion" : "nutrients_per_100g";
  const given = item[field] ?? {};
  const problems = unknownKeyProblems(checkKey, given, { position, field });
  if (field === "nutrients_per_portion" && portion === null) {
    const expected = "nutrients_per_portion ile birlikte verilmeli: yiyeceğin porsiyonu tanımlı değil";
    problems.push(problem({ position, field: "default_portion_g", received: undefined, expected }));
  }
  const converted = field === "nutrients_per_portion" && portion !== null ? perHundred(knownValues(given), portion) : {};
  for (const [key, amount] of Object.entries(converted)) {
    if (amount <= MAX_PER_100G) continue;
    const expected = `${portion} g'lık porsiyona sığacak bir değer olmalı`;
    problems.push(problem({ position, field: `${field}.${key}`, received: given[key], expected }));
  }
  if (problems.length > 0) throw new ServiceError("invalid_input", problems);
  return { ...given, ...converted };
}

function planGiven(item: FoodInput, rules: Rules): Planned {
  // Adın ve kaynağın verildiğini şema denetlemiştir.
  const { name = "", brand = null, aliases = [], edible_ratio = null, default_portion_g = null, source = "general_estimate", verified = false } = item;
  const nutrients_per_100g = Object.fromEntries(knownValues(givenValues(item, default_portion_g, rules)));
  return { after: { name, brand, aliases, edible_ratio, default_portion_g, source, verified, deleted_at: null, nutrients_per_100g } };
}

/**
 * Yenmiş bir ya da birkaç kayıttan yiyecek; toplamları `portions` porsiyondur. 100 gramın değeri kayıtların kendi
 * gramından bulunur: "2 paket" kaydına tek paketin gramı verilince değerler katlanmaz. Gram bilinmiyorsa verilen porsiyona
 * güvenilir; o yanlış olsa da bir porsiyonun besinleri doğru çıkar. Bir besin kayıtların birinde bile bilinmiyorsa
 * bilinmiyor kalır: eksik toplam tam gibi yazılmaz. Kayıtlardaki eski su değeri taşınmaz.
 */
function planFromEntries(item: FoodInput, ids: number[], { position, entries, keys }: Rules): Planned {
  const reject = (field: string, received: unknown, expected: string) => problem({ position, field, received, expected });
  const missing = ids.filter((id) => !entries.has(id));
  if (missing.length > 0) throw new ServiceError("not_found", missing.map((id) => reject("from_entries", id, "var olan kayıtlar olmalı")));
  const chosen = ids.flatMap((id) => entries.get(id) ?? []);
  const deleted = chosen.filter(({ deleted_at }) => deleted_at !== null);
  if (deleted.length > 0) throw new ServiceError("conflict", deleted.map(({ id }) => reject("from_entries", id, "silinmemiş kayıtlar olmalı")));

  const [only] = chosen;
  if (chosen.length === 1 && only && only.food_id !== null) {
    const expected = `serbest bir kayıt ya da birden çok kayıt olmalı: bu kayıt zaten kütüphanedeki ${only.food_id} kimlikli yiyecekten`;
    throw new ServiceError("invalid_input", [reject("from_entries", only.id, expected)]);
  }
  const unweighed = chosen.filter(({ edible_grams }) => edible_grams === null).map(({ id }) => id);
  const isWeighed = unweighed.length === 0;
  if (isWeighed && item.default_portion_g != null && item.portions !== undefined) {
    const expected = "default_portion_g ile birlikte verilmemeli: kayıtların gramı biliniyor, ikisinden biri yeter";
    throw new ServiceError("invalid_input", [reject("portions", item.portions, expected)]);
  }
  const { portions = 1 } = item;
  // toPrecision, 0,1 + 0,2 gibi toplamların ikili sayı artığını temizler.
  const weighed = Number(chosen.reduce((sum, { edible_grams }) => sum + (edible_grams ?? 0), 0).toPrecision(12));
  // Bölünen porsiyon ekranda görünür: 33,3333333333 g değil 33,333 g. 100 gramın değeri bundan etkilenmez.
  const share = portions === 1 ? weighed : Number((weighed / portions).toPrecision(5));
  const default_portion_g = item.default_portion_g ?? (isWeighed ? share : null);
  if (default_portion_g === null) {
    const expected = `verilmeli: gramı bilinmeyen kayıt var (${unweighed.join(", ")}). Tahmini olabilir, porsiyonun besinlerini değiştirmez`;
    throw new ServiceError("invalid_input", [reject("default_portion_g", item.default_portion_g, expected)]);
  }

  const known = keys.filter((key) => chosen.some(({ nutrients }) => nutrients[key] !== undefined));
  const incomplete = known.filter((key) => chosen.some(({ nutrients }) => nutrients[key] === undefined));
  const sums = known
    .filter((key) => !incomplete.includes(key))
    .map((key): [string, number] => [key, chosen.reduce((sum, { nutrients }) => sum + (nutrients[key] ?? 0), 0)]);
  const nutrients_per_100g = perHundred(sums, isWeighed ? weighed : default_portion_g * portions);
  const isTooLarge = default_portion_g > MAX_AMOUNT || Object.values(nutrients_per_100g).some((amount) => amount > MAX_PER_100G || (amount * default_portion_g) / 100 > MAX_AMOUNT);
  if (isTooLarge) throw new ServiceError("invalid_input", [reject("from_entries", ids, "toplamı bir porsiyona sığacak kayıtlar olmalı")]);

  const weakest = SOURCES[Math.max(...chosen.map(({ source }) => SOURCES.indexOf(source)))] ?? "general_estimate";
  const { name = only?.name ?? "", brand = null, aliases = [], edible_ratio = null, source = weakest, verified = false } = item;
  return { after: { name, brand, aliases, edible_ratio, default_portion_g, source, verified, deleted_at: null, nutrients_per_100g }, ...(incomplete.length > 0 && { incomplete }) };
}

/**
 * Yalnızca verilen alanlar değişir. Besinlerde de yalnızca verilen anahtarlar değişir; null o değeri "bilinmiyor"
 * yapar. Eş adlar listesi bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.
 */
function planEdit(before: Food, item: FoodInput, now: Date, rules: Rules): Planned {
  const { position } = rules;
  const isOut = before.deleted_at !== null;
  const conflict = (expected: string) => new ServiceError("conflict", [problem({ position, field: "id", received: before.id, expected })]);
  if (item.removed !== undefined) {
    if (item.removed && isOut) throw conflict("kütüphanede duran bir yiyecek olmalı; bu yiyecek zaten çıkarılmış");
    if (!item.removed && !isOut) throw conflict("kütüphaneden çıkarılmış bir yiyecek olmalı");
    return { after: { ...before, deleted_at: item.removed ? now.toISOString() : null } };
  }
  if (isOut) throw conflict("kütüphanede duran bir yiyecek olmalı; bu yiyecek çıkarılmış, önce removed: false ile geri getirilmeli");

  const { id: _id, removed: _removed, nutrients_per_100g: _values, nutrients_per_portion: _portion, from_entries: _entries, portions: _portions, ...fields } = item;
  const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<NewFood>;
  const after = { ...before, ...given };
  const values = { ...before.nutrients_per_100g, ...givenValues(item, after.default_portion_g, rules) };
  return { after: { ...after, nutrients_per_100g: Object.fromEntries(knownValues(values)) } };
}

/** Düzeltmenin değiştirebildiği sütunlar, Postgres türleriyle. */
const EDITED = {
  name: "text", brand: "text", aliases: "json", edible_ratio: "float8", default_portion_g: "float8", source: "text", verified: "boolean", deleted_at: "timestamptz",
};

/** Yenileri ekler, ötekilerin üzerine yazar; sorgu sayısı yiyecek sayısıyla artmaz. Kimlikler listenin sırasıyladır. */
async function store(user: UserTx, planned: { before?: Food; after: NewFood }[]): Promise<number[]> {
  const added = planned.filter(({ before }) => !before).map(({ after: { nutrients_per_100g: _values, ...row } }) => ({ ...row, user_id: user.userId }));
  const created = added.length > 0 ? await user.tx.insert(foods).values(added).returning({ id: foods.id }) : [];
  // Numaralar listedeki sırayla verilir; küçükten büyüğe dizilince yiyeceğin sırasıdır.
  const numbers = created.map(({ id }) => id).sort((a, b) => a - b);
  const stored = planned.map(({ before, after }) => ({ ...after, id: before?.id ?? numbers.shift() ?? Number.NaN }));

  const edited = stored.filter((_food, index) => planned[index]?.before);
  if (edited.length > 0) {
    await overwriteRows(user, foods, EDITED, edited);
    await user.tx.delete(foodNutrients).where(inArray(foodNutrients.food_id, edited.map(({ id }) => id)));
  }
  const values = stored.flatMap(({ id, nutrients_per_100g }) => Object.entries(nutrients_per_100g).map(([nutrient_key, amount]) => ({ food_id: id, nutrient_key, amount })));
  if (values.length > 0) await user.tx.insert(foodNutrients).values(values);
  return stored.map(({ id }) => id);
}

type Named = Pick<Food, "id" | "name" | "brand" | "deleted_at">;
const identityOf = ({ name, brand }: Pick<Food, "name" | "brand">) => `${normalizeText(name)}|${normalizeText(brand ?? "")}`;

/** Aynı ad ve markayla ikinci satır çoğu zaman yanlışlıkladır; ama bazen bilerektir, o yüzden uyarı. */
function duplicateWarnings(library: Named[], food: Food, position: number | null): Warning[] {
  return library
    .filter((other) => other.id !== food.id && identityOf(other) === identityOf(food))
    .map((other) => ({
      code: "duplicate_food",
      position,
      field: "name",
      received: food.name,
      message:
        positionPrefix(position) +
        (other.deleted_at === null
          ? `Kütüphanede aynı ad ve markayla başka bir yiyecek var: id ${other.id}`
          : `Aynı ad ve markayla bir yiyecek kütüphaneden çıkarılmıştı: id ${other.id}`),
    }));
}

/**
 * Porsiyonu tanımlı yiyecekte porsiyona bakılır: 1 gramlık bir tabletin 100 gramı kimsenin yemediği bir miktardır ve
 * her takviyeyi uyarılı gösterirdi.
 */
function amountWarnings(measures: Measures, food: Food, day: string, position: number | null): Warning[] {
  const { default_portion_g: portion, nutrients_per_100g } = food;
  if (portion === null) return unusualAmounts(measures, nutrients_per_100g, { day, position, grams: 100, field: "nutrients_per_100g" });
  return unusualAmounts(measures, portionValues(food) ?? {}, { day, position, grams: portion, field: "nutrients_per_portion" });
}

/** Bir porsiyonun değerleri; porsiyonu tanımlı değilse yok. */
export function portionValues({ default_portion_g: portion, nutrients_per_100g }: Pick<Food, "default_portion_g" | "nutrients_per_100g">): Record<string, number> | null {
  if (portion === null) return null;
  return Object.fromEntries(Object.entries(nutrients_per_100g).map(([key, amount]) => [key, (amount * portion) / 100]));
}

/** Tek ve toplu yazmanın ortak işi. Tek yazmada sorunların sırası (`position`) yoktur. */
function saveFoods(user: UserDb, context: WriteContext, operation: string, input: unknown, items: FoodInput[], { single = false } = {}): Promise<FoodsResult> {
  return write(user, context, operation, input, async ({ user, now, record }) => {
    const added = items.filter(({ id }) => id === undefined).length;
    if (added > 0) await requireRoom(user, "foods", added);
    const found = new Map((await readFoods(user, [...new Set(items.flatMap(({ id }) => id ?? []))])).map((food) => [food.id, food]));
    const sources = await readEntries(user, [...new Set(items.flatMap(({ from_entries }) => from_entries ?? []))]);
    const entries = new Map(sources.map((entry) => [entry.id, entry]));
    const keys = withoutWater(await listNutrients(user.tx)).map(({ key }) => key);
    const checkKey = await writtenKeyChecker(user.tx);

    const seen = new Set<number>();
    const planned = collectFailures(items, (item, index) => {
      const { id, from_entries } = item;
      const rules = { checkKey, position: single ? null : index + 1, entries, keys };
      const { position } = rules;
      if (id === undefined) return { position, before: undefined, ...(from_entries ? planFromEntries(item, from_entries, rules) : planGiven(item, rules)) };
      if (seen.has(id)) {
        const expected = "listede bir kez geçmeli; bir yiyeceğin bütün değişiklikleri tek satırda verilir";
        throw new ServiceError("invalid_input", [problem({ position, field: "id", received: id, expected })]);
      }
      seen.add(id);
      const before = found.get(id);
      if (!before) throw notFound("yiyecek", "id", id, position);
      return { position, before, ...planEdit(before, item, now, rules) };
    });

    const written = await readFoods(user, await store(user, planned));
    await record(
      ...written.map((after, index) => {
        const before = planned[index]?.before ?? null;
        const moved = before && before.deleted_at !== after.deleted_at;
        const action = !before ? "create" : !moved ? "update" : after.deleted_at === null ? "restore" : "delete";
        return { entity: "food" as const, entity_id: String(after.id), action: action as "create" | "update" | "restore" | "delete", before, after };
      }),
    );

    const today = dayOf(now, await getProfile(user));
    const measures = await readMeasures(user);
    const columns = { id: foods.id, name: foods.name, brand: foods.brand, deleted_at: foods.deleted_at };
    const library = await user.tx.select(columns).from(foods).where(mine(foods, user)).orderBy(asc(foods.id));
    const warnings = planned.flatMap(({ position, before }, index) => {
      const food = written[index];
      if (!food) return [];
      const isNamed = !before || before.deleted_at !== null || food.name !== before.name || food.brand !== before.brand;
      const known = new Set(before && amountWarnings(measures, before, today, position).map(({ message }) => message));
      const amounts = amountWarnings(measures, food, today, position).filter(({ message }) => !known.has(message));
      return [...(isNamed ? duplicateWarnings(library, food, position) : []), ...amounts];
    });
    return { foods: written.map((food, index) => ({ ...food, ...(planned[index]?.incomplete && { incomplete_nutrients: planned[index].incomplete }) })), warnings };
  });
}

/** Yiyeceklerin hepsini ya da hiçbirini yazar: yenisini ekler, var olanı düzeltir, çıkarır ya da geri getirir. */
export async function upsertFoods(user: UserDb, context: WriteContext, input: z.input<typeof upsertFoodsInput>): Promise<FoodsResult> {
  return saveFoods(user, context, "upsert_foods", input, parseInput(upsertFoodsInput, input).foods);
}

export const foodIdInput = strictObject({ id: rowId });
type FoodId = z.input<typeof foodIdInput>;

/** Kütüphaneden çıkarır: aramadan düşer, yeni kayıt girilemez. Satır durur, ondan yapılmış kayıtlar değişmez. */
export const deleteFood = (user: UserDb, context: WriteContext, input: FoodId) => setRemoved(user, context, "delete_food", input, true);
export const restoreFood = (user: UserDb, context: WriteContext, input: FoodId) => setRemoved(user, context, "restore_food", input, false);

async function setRemoved(user: UserDb, context: WriteContext, operation: string, input: FoodId, removed: boolean): Promise<{ food: Food }> {
  const { foods } = await saveFoods(user, context, operation, input, [{ ...parseInput(foodIdInput, input), removed }], { single: true });
  const [food] = foods;
  if (!food) throw new Error("Yazılan yiyecek geri okunamadı");
  return { food };
}
