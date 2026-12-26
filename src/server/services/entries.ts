import { isDeepStrictEqual } from "node:util";
import { eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import * as z from "zod";
import { mine, read, type UserData, type UserDb, type UserTx, withoutOwner } from "../db/user.ts";
import { CONFIDENCES, entries, entryNutrients, GRAMS_BASES, MEALS, SOURCES } from "../db/nutrition-schema.ts";
import { requireRoom } from "./capacity.ts";
import { calendarDay, type DaySettings, dayOf } from "./day.ts";
import { notFound, type Problem, problem, ServiceError, type Warning } from "./errors.ts";
import { type Food, readFoods } from "./foods.ts";
import { FIRST_DAY, isoDate, MAX_AMOUNT, notBefore, notEmpty, oneOf, pageLimit, pageOffset, parseInput, positiveNumber, requiredText, rowId, sourceMeaning, strictObject, zonedTime } from "./input.ts";
import { knownValues, nutrientValues, scaledValueProblems, unknownKeyProblems } from "./nutrient-values.ts";
import { byKey, type KeyChecker, listNutrients, nutrientKeyChecker } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { nutrientRounder, preciseRounder, roundAmount } from "./round.ts";
import { matchesWords, normalizeText } from "./text.ts";
import { getSummary, type Summary } from "./summary.ts";
import { type Measures, readMeasures, unusualAmounts } from "./unusual.ts";
import { type WriteContext, write } from "./write.ts";

export type Entry = Omit<typeof entries.$inferSelect, "user_id"> & { nutrients: Record<string, number> };
/** Dışarı verilen kayıt: `nutrients` gösterim, `precise_nutrients` kaydın kendi hassasiyetiyle. */
export type ShownEntry = Entry & { precise_nutrients: Record<string, number> };

const eatenAt =
  "saat dilimli ISO 8601 zamanı (2026-12-19T13:30:00+03:00) ya da yalnızca gün (2026-12-19) olmalı";
const gramsMeaning = "Yenen gram; with_shell ise kabuğuyla tartılan gram";
const portionsMeaning = "grams yerine: yiyeceğin porsiyonundan (default_portion_g) kaç tane yendiği; 0.5 olabilir";
/** Porsiyon yenen gramdır: ikisi aynı miktarı söyler, kabuklu ağırlık ise başka bir şeydir. */
const onlyOneAmount = "grams ile birlikte verilmemeli, ikisinden biri yeter";
const portionIsEaten = "portions ile birlikte eaten olmalı: porsiyon yenen gramdır";
const entryFields = {
  eaten_at: z.union(
    [...zonedTime, z.iso.date()],
    eatenAt,
  ).describe(
    "Yenme zamanı, saat dilimiyle: 2026-12-19T13:30:00+03:00. Saat bilinmiyorsa yalnızca gün: 2026-12-19. " +
      "Saatle gelen kaydın gününü sunucu bulur; gün başlangıcından (day_start) önce yenen önceki güne yazılır",
  ),
  day: isoDate
    .optional()
    .describe(
      "Kaydın yazılacağı gün. Yalnızca kullanıcı sunucunun bulacağından başka bir gün isterse verilir, her kayda yazılmaz; " +
        "saat olduğu gibi kalır. Saatin takvim gününden en çok bir gün uzak olabilir",
    ),
  meal: oneOf(MEALS),
  food_id: rowId.nullish().describe("Kütüphanedeki yiyecek. Verilirse grams ya da portions gerekir, name ve nutrients verilmez"),
  grams: positiveNumber.nullish().describe(gramsMeaning),
  portions: positiveNumber.nullish().describe(portionsMeaning),
  grams_basis: oneOf(GRAMS_BASES)
    .nullish()
    .describe("Neyin tartıldığı; verilmezse eaten. with_shell ise sunucu yenebilir oranla çarpar"),
  name: requiredText(200).nullish().describe("Yalnızca serbest kayıtta: nutrients ile birlikte"),
  nutrients: nutrientValues
    .nullish()
    .describe("Yalnızca serbest kayıtta: kaydın toplam değerleri (100 gram başına değil). Bilinmeyen yazılmaz"),
  quantity_text: requiredText(200).nullish().describe('Serbest metin miktar, örnek: "2 küçük paket"'),
  source: oneOf(SOURCES).describe(sourceMeaning),
  confidence: oneOf(CONFIDENCES).describe("Değerlere ne kadar güvenildiği. Tahmin edilen değerde low"),
  note: requiredText(1000).nullish(),
};

/** İki biçim vardır: kütüphaneden (food_id ile grams ya da portions) ya da serbest (name, nutrients). */
const newEntry = strictObject(entryFields).superRefine((entry, ctx) => {
  const reject = (field: keyof typeof entryFields, message: string) =>
    ctx.addIssue({ code: "custom", path: [field], message });
  if (entry.food_id != null) {
    if (entry.grams == null && entry.portions == null) reject("grams", "ya da portions food_id ile birlikte verilmeli");
    if (entry.grams != null && entry.portions != null) reject("portions", onlyOneAmount);
    if (entry.portions != null && entry.grams_basis === "with_shell") reject("grams_basis", portionIsEaten);
    if (entry.name != null) reject("name", "food_id ile birlikte verilmemeli, ad kütüphaneden gelir");
    if (entry.nutrients != null) reject("nutrients", "food_id ile birlikte verilmemeli, besinler kütüphaneden hesaplanır");
  } else if (entry.name == null && entry.nutrients == null) {
    reject("food_id", "ve grams (kütüphaneden) ya da name ve nutrients (serbest) verilmeli");
  } else {
    if (entry.name == null) reject("name", "nutrients ile birlikte verilmeli");
    if (entry.nutrients == null || knownValues(entry.nutrients).length === 0) {
      reject("nutrients", "en az bir besinin miktarını içermeli");
    }
    if (entry.grams_basis === "with_shell") {
      reject("grams_basis", "serbest kayıtta eaten olmalı, yenebilir oran yalnızca kütüphanede var");
    }
    if (entry.portions != null) reject("portions", "yalnızca food_id ile verilmeli, serbest kaydın porsiyonu bilinmez");
  }
});
type NewEntry = z.output<typeof newEntry>;

const entryCount = "1 ile 100 arasında kayıt içeren liste olmalı";
export const createEntriesInput = strictObject({
  entries: z.array(newEntry, entryCount).min(1, entryCount).max(100, entryCount),
});

export const updateEntryInput = strictObject({
  id: rowId,
  eaten_at: entryFields.eaten_at.optional(),
  day: entryFields.day,
  meal: entryFields.meal.optional(),
  name: requiredText(200).optional(),
  grams: positiveNumber.optional().describe(gramsMeaning),
  portions: positiveNumber.optional().describe(portionsMeaning),
  grams_basis: oneOf(GRAMS_BASES).optional().describe("Neyin tartıldığı"),
  nutrients: nutrientValues
    .optional()
    .describe("Yalnızca verilen besinler değişir, null o değeri bilinmiyor yapar. grams ile gelirse yeni gramın değerleridir"),
  quantity_text: entryFields.quantity_text,
  source: entryFields.source.optional(),
  confidence: entryFields.confidence.optional(),
  note: entryFields.note,
}).superRefine(({ id: _id, ...patch }, ctx) => {
  const reject = (path: string[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (!notEmpty(patch)) reject([], "id dışında en az bir alan içermeli");
  if (patch.portions === undefined) return;
  if (patch.grams !== undefined) reject(["portions"], onlyOneAmount);
  if (patch.grams_basis === "with_shell") reject(["grams_basis"], portionIsEaten);
});
type Edit = z.output<typeof updateEntryInput>;

const editCount = "1 ile 100 arasında düzeltme içeren liste olmalı";
export const updateEntriesInput = strictObject({
  entries: z.array(updateEntryInput, editCount).min(1, editCount).max(100, editCount),
});

type Placement = { day: string; eaten_at: string | null };
type SentTime = { eaten_at?: string; day?: string };
const hasTime = (eaten_at: string) => eaten_at.includes("T");

/** Saat verilmediyse kayıt doğrudan o güne aittir; gün sınırı yalnızca saati bilinen kayda uygulanır. Elle seçilen gün geçer. */
function placeInTime(eaten_at: string, settings: DaySettings, chosen?: string): Placement {
  if (!hasTime(eaten_at)) return { day: chosen ?? eaten_at, eaten_at: null };
  return { day: chosen ?? dayOf(new Date(eaten_at), settings), eaten_at };
}

/**
 * Düzeltmenin zamanı. Saat değişince gün yeniden bulunur; yalnızca kuralın verdiğinden başka bir güne yazılmış kayıt,
 * saati aynı takvim gününde düzelince yerinde kalır. Yoksa 03:30'u 03:40 yapmak elle seçilmiş günü geri alırdı.
 */
function moveInTime(before: Placement, { eaten_at, day }: SentTime, settings: DaySettings): Placement {
  const calendar = (at: string) => calendarDay(new Date(at), settings.time_zone);
  // Aynı an başka yazılışla (Z, +03:00) gelirse zaman değişmiş sayılmaz; yoksa Geçmiş'e boş bir düzeltme düşerdi.
  const isSame = before.eaten_at !== null && eaten_at !== undefined && hasTime(eaten_at) && Date.parse(eaten_at) === Date.parse(before.eaten_at);
  if (eaten_at === undefined || isSame) return { day: day ?? before.day, eaten_at: before.eaten_at };
  const moved = placeInTime(eaten_at, settings, day);
  if (day !== undefined || moved.eaten_at === null || before.eaten_at === null) return moved;
  const isChosen = before.day !== dayOf(new Date(before.eaten_at), settings);
  return isChosen && calendar(before.eaten_at) === calendar(moved.eaten_at) ? { ...moved, day: before.day } : moved;
}

const DAY_MS = 86_400_000;
const addMonths = (day: string, months: number) => {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + months, date)).toISOString().slice(0, 10);
};

/**
 * Yılı yanlış yazılmış kayıt ("2206") bir daha hiçbir özette görünmez, o yüzden reddedilir. Bir yıla kadar
 * ilerisi ve altı aydan eskisi mümkündür ama olağan değildir; onlar `entryWarnings` ile uyarı döndürür.
 * Elle seçilen gün ayrıca yemeğin yendiği güne bakar: iki gün ötesi yazım yanlışıdır.
 */
function dayProblems(placed: Placement, sent: SentTime, settings: DaySettings, today: string, position: number | null): Problem[] {
  const problems: Problem[] = [];
  const [field, received] = sent.day === undefined ? (["eaten_at", sent.eaten_at] as const) : (["day", sent.day] as const);
  const reject = (expected: string) => problems.push(problem({ position, field, received, expected }));
  const last = addMonths(today, 12);
  if (placed.day < FIRST_DAY || placed.day > last) reject(`${FIRST_DAY} ile ${last} arasında bir gün olmalı`);
  if (sent.day === undefined) return problems;
  if (placed.eaten_at !== null) {
    const eaten = calendarDay(new Date(placed.eaten_at), settings.time_zone);
    if (Math.abs(Date.parse(sent.day) - Date.parse(eaten)) > DAY_MS) reject(`yendiği takvim gününden (${eaten}) en çok bir gün uzak olmalı`);
  } else if (sent.eaten_at !== undefined && sent.eaten_at !== sent.day) {
    reject(`eaten_at ile aynı gün olmalı (${sent.eaten_at}): saatsiz kayıtta tek gün vardır`);
  }
  return problems;
}

/** Kayıtları besinleriyle, yuvarlanmadan okur. Sıra, verilen kimliklerin sırasıdır; olmayan ve başkasının olan atlanır. */
export async function readEntries(user: UserTx, ids: number[]): Promise<Entry[]> {
  const byId = new Map<number, Entry>();
  for (const row of await user.tx.select(withoutOwner(entries)).from(entries).where(mine(entries, user, inArray(entries.id, ids)))) {
    byId.set(row.id, { ...row, nutrients: {} });
  }
  for (const { entry_id, nutrient_key, amount } of await user.tx
    .select()
    .from(entryNutrients)
    .where(inArray(entryNutrients.entry_id, [...byId.keys()]))
    .orderBy(byKey(entryNutrients.nutrient_key))) {
    const entry = byId.get(entry_id);
    if (entry) entry.nutrients[nutrient_key] = amount;
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

async function writeNutrients(user: UserTx, byEntry: Map<number, [key: string, amount: number][]>) {
  const rows = [...byEntry].flatMap(([entry_id, values]) => values.map(([nutrient_key, amount]) => ({ entry_id, nutrient_key, amount })));
  if (rows.length > 0) await user.tx.insert(entryNutrients).values(rows);
}

/** Dışarı verilen hali. */
export async function entryRounder(user: UserTx) {
  const tracked = await listNutrients(user.tx);
  const [shown, precise] = [nutrientRounder(tracked), preciseRounder(tracked)];
  const rounded = (values: Entry["nutrients"], round: typeof shown) =>
    Object.fromEntries(Object.entries(values).map(([key, amount]) => [key, round(key, amount)]));
  return (entry: Entry): ShownEntry => ({
    ...entry,
    grams: entry.grams && roundAmount(entry.grams),
    edible_grams: entry.edible_grams && roundAmount(entry.edible_grams),
    nutrients: rounded(entry.nutrients, shown),
    precise_nutrients: rounded(entry.nutrients, precise),
  });
}

type Basis = (typeof GRAMS_BASES)[number];
type Measured = Pick<
  typeof entries.$inferInsert,
  "name" | "grams" | "grams_basis" | "edible_grams" | "edible_ratio"
> & { nutrients: [key: string, amount: number][] };

const noEdibleRatio = "eaten olmalı: yiyeceğin yenebilir oranı (edible_ratio) kütüphanede tanımlı değil";

type Portioned = Pick<Food, "default_portion_g">;

/** Kütüphane kaydının gramı: ya doğrudan verilmiştir ya da yiyeceğin şimdiki porsiyonundan bulunur. */
function gramsOf({ grams, portions }: Pick<NewEntry, "grams" | "portions">, food: Portioned, position: number | null): { grams: number } | { failure: Problem } {
  if (portions == null) return { grams: grams ?? Number.NaN };
  const reject = (expected: string) => ({ failure: problem({ position, field: "portions", received: portions, expected }) });
  if (food.default_portion_g === null) {
    return reject("verilemez, yiyeceğin porsiyonu tanımlı değil: grams verilmeli ya da default_portion_g upsert_food ile eklenmeli");
  }
  const total = portions * food.default_portion_g;
  return total > 0 && total <= MAX_AMOUNT ? { grams: total } : reject(`hesaplanan gramı 0 ile ${MAX_AMOUNT} arasında tutmalı`);
}

/** Yiyeceğin o andaki değerlerinden kaydın kendi kopyasını çıkarır. */
function measureFood(food: Food, grams: number, basis: Basis): Measured {
  const edible_grams = basis === "with_shell" ? grams * (food.edible_ratio ?? Number.NaN) : grams;
  return {
    name: food.name,
    grams,
    grams_basis: basis,
    edible_grams,
    edible_ratio: food.edible_ratio,
    nutrients: Object.entries(food.nutrients_per_100g).map(([key, per100g]) => [key, (per100g * edible_grams) / 100]),
  };
}

/** Besinler kaydın toplamı olarak geldiği için gram burada yalnızca bilgidir. */
function measureFree({ name, grams, nutrients }: NewEntry): Measured {
  return {
    name: name ?? "",
    ...(grams != null && { grams, grams_basis: "eaten", edible_grams: grams }),
    nutrients: knownValues(nutrients ?? {}),
  };
}

const HIGH_ENERGY_KCAL = 3000;
const positionPrefix = (position: number | null) => (position === null ? "" : `${position}. kayıt: `);

/** Mümkün ama sıra dışı değerler. Kayıt yine de yazılır. */
function entryWarnings(measures: Measures, entry: Entry, today: string, position: number | null): Warning[] {
  const prefix = positionPrefix(position);
  const warnings: Warning[] = [];
  const energy = entry.nutrients.energy;
  if (energy !== undefined && energy > HIGH_ENERGY_KCAL) {
    const received = roundAmount(energy);
    const message = `${prefix}tek kayıtta ${HIGH_ENERGY_KCAL} kcal üstü, gelen: ${received}`;
    warnings.push({ code: "high_energy", position, field: "nutrients.energy", received, message });
  }
  const { day, edible_grams: grams } = entry;
  warnings.push(...unusualAmounts(measures, entry.nutrients, { day, grams, position, field: "nutrients" }));
  if (entry.day > today) {
    const message = `${prefix}kayıt ileri bir güne yazıldı: ${entry.day}, bugün: ${today}`;
    warnings.push({ code: "future_day", position, field: "eaten_at", received: entry.eaten_at ?? entry.day, message });
  }
  if (entry.day < addMonths(today, -6)) {
    const message = `${prefix}kayıt altı aydan eski bir güne yazıldı: ${entry.day}, bugün: ${today}`;
    warnings.push({ code: "old_day", position, field: "eaten_at", received: entry.eaten_at ?? entry.day, message });
  }
  return warnings;
}

/** Yazmanın etkilediği günler. Özeti yazılmayanların yalnızca tarihi söylenir; hepsi özetlendiyse o alan yoktur. */
type TouchedDays = { day_summaries: Summary[]; days_without_summary?: string[] };

/** Geniş bir içe aktarmada yalnızca en son günler özetlenir: her günün özeti ayrı sorgulardır. */
const MAX_SUMMARIES = 3;

/** Yazmadan etkilenen günlerin güncel özeti, tarih sırasıyla; ikinci bir okuma gerekmesin diye döner. */
async function summarizeDays(user: UserTx, days: string[]): Promise<TouchedDays> {
  const touched = [...new Set(days)].sort();
  const skipped = touched.splice(0, Math.max(0, touched.length - MAX_SUMMARIES));
  const day_summaries: Summary[] = [];
  for (const date of touched) day_summaries.push(await getSummary(user, { period: "day", date }));
  return { day_summaries, ...(skipped.length > 0 && { days_without_summary: skipped }) };
}

/** Kayıtların hepsini ya da hiçbirini yazar. */
export async function createEntries(
  user: UserDb,
  context: WriteContext,
  input: z.input<typeof createEntriesInput>,
): Promise<EntriesResult> {
  const list = parseInput(createEntriesInput, input).entries;
  return write(user, context, "create_entries", input, async ({ user, now, actor, record }) => {
    await requireRoom(user, "entries", list.length);
    const settings = await getProfile(user);
    const today = dayOf(now, settings);
    const checkKey = await nutrientKeyChecker(user.tx);
    const library = new Map(
      (await readFoods(user, [...new Set(list.flatMap((entry) => entry.food_id ?? []))])).map((food) => [food.id, food]),
    );
    const problems: Problem[] = [];
    const prepared = list.map((entry, index) => {
      const position = index + 1;
      const time = placeInTime(entry.eaten_at, settings, entry.day);
      problems.push(...dayProblems(time, entry, settings, today, position));
      problems.push(...unknownKeyProblems(checkKey, entry.nutrients ?? {}, { position, field: "nutrients" }));
      if (entry.food_id == null) return { entry, time, measured: measureFree(entry) };
      const food = library.get(entry.food_id);
      const basis = entry.grams_basis ?? "eaten";
      if (!food || food.deleted_at !== null) {
        const expected = food ? "kütüphanede duran bir yiyecek olmalı; bu yiyecek kütüphaneden çıkarılmış" : "kütüphanede var olan bir yiyecek olmalı";
        problems.push(problem({ position, field: "food_id", received: entry.food_id, expected }));
      } else if (basis === "with_shell" && food.edible_ratio === null) {
        problems.push(problem({ position, field: "grams_basis", received: basis, expected: noEdibleRatio }));
      } else {
        const amount = gramsOf(entry, food, position);
        if ("failure" in amount) problems.push(amount.failure);
        else {
          const measured = measureFood(food, amount.grams, basis);
          problems.push(...scaledValueProblems(measured.nutrients, { position, ...entry }));
          return { entry, time, measured };
        }
      }
      return { entry, time, measured: measureFree(entry) };
    });
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    const rows = prepared.map(({ entry, time, measured: { nutrients: _nutrients, ...measured } }) => ({
      user_id: user.userId,
      ...time,
      ...measured,
      meal: entry.meal,
      food_id: entry.food_id,
      quantity_text: entry.quantity_text,
      source: entry.source,
      confidence: entry.confidence,
      note: entry.note,
      created_by: actor,
    }));
    // Numaralar listedeki sırayla verilir; küçükten büyüğe dizilince kaydın sırasıdır.
    const ids = (await user.tx.insert(entries).values(rows).returning({ id: entries.id })).map(({ id }) => id).sort((a, b) => a - b);
    await writeNutrients(user, new Map(prepared.map(({ measured }, index) => [ids[index] ?? Number.NaN, measured.nutrients])));
    const created = await readEntries(user, ids);
    await record(
      ...created.map((entry) => ({ entity: "entry" as const, entity_id: String(entry.id), action: "create" as const, before: null, after: entry })),
    );
    const measures = await readMeasures(user);
    return {
      entries: created.map(await entryRounder(user)),
      warnings: created.flatMap((entry, index) => entryWarnings(measures, entry, today, index + 1)),
      ...(await summarizeDays(
        user,
        created.map((entry) => entry.day),
      )),
    };
  });
}

export type EntriesResult = TouchedDays & { entries: ShownEntry[]; warnings: Warning[] };
export type EntryResult = TouchedDays & { entry: ShownEntry; warnings: Warning[] };

/** Kayıt düzeltilip silinebilir durumda değilse nedeni. */
function whyNotActive(entry: Entry | undefined, id: number, ifDeleted: string, position: number | null = null): ServiceError | undefined {
  if (!entry) return notFound("kayıt", "id", id, position);
  if (entry.deleted_at === null) return undefined;
  return new ServiceError("conflict", [problem({ position, field: "id", received: id, expected: ifDeleted })]);
}

type EditRules = {
  settings: DaySettings;
  today: string;
  checkKey: KeyChecker;
  position: number | null;
  /** Kaydın yiyeceği, şimdiki haliyle; yalnızca porsiyonuna bakılır. Serbest kayıtta yoktur. */
  food: Portioned | undefined;
};

/**
 * Yalnızca verilen alanlar değişir. Kütüphane kaydında gram ya da tartım biçimi değişince besinler,
 * yiyeceğin şimdiki değerlerinden değil kaydın kendi kopyasından, yenen gramın oranıyla hesaplanır.
 */
function editEntry(before: Entry, edit: Edit, { settings, today, checkKey, position, food }: EditRules): { after: Entry; problems: Problem[] } {
  const { id: _id, eaten_at, day, grams, portions, grams_basis, nutrients = {}, ...fields } = edit;
  const problems = unknownKeyProblems(checkKey, nutrients, { position, field: "nutrients" });
  const after: Entry = { ...before, nutrients: { ...before.nutrients } };
  Object.assign(after, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));

  const fromLibrary = before.food_id !== null;
  if (grams_basis === "with_shell" && before.edible_ratio === null) {
    const expected = fromLibrary ? noEdibleRatio : "serbest kayıtta eaten olmalı, yenebilir oran yalnızca kütüphanede var";
    problems.push(problem({ position, field: "grams_basis", received: grams_basis, expected }));
  }
  if (eaten_at !== undefined || day !== undefined) {
    const time = moveInTime(before, { eaten_at, day }, settings);
    problems.push(...dayProblems(time, { eaten_at, day }, settings, today, position));
    Object.assign(after, time);
  }
  let measured = grams ?? before.grams;
  if (portions !== undefined) {
    if (food) {
      const amount = gramsOf({ portions }, food, position);
      if ("failure" in amount) problems.push(amount.failure);
      else measured = amount.grams;
    } else {
      const expected = "yalnızca kütüphane kaydında verilmeli; serbest kaydın gramı grams, toplamları nutrients ile düzeltilir";
      problems.push(problem({ position, field: "portions", received: portions, expected }));
    }
  }
  if (measured !== null && (grams !== undefined || portions !== undefined || grams_basis !== undefined)) {
    const basis = grams_basis ?? (portions === undefined ? before.grams_basis : null) ?? "eaten";
    const edible_grams = basis === "with_shell" ? measured * (before.edible_ratio ?? Number.NaN) : measured;
    Object.assign(after, { grams: measured, grams_basis: basis, edible_grams });
    if (fromLibrary && before.edible_grams !== null) {
      const scale = edible_grams / before.edible_grams;
      after.nutrients = Object.fromEntries(Object.entries(before.nutrients).map(([key, amount]) => [key, amount * scale]));
      problems.push(...scaledValueProblems(Object.entries(after.nutrients), { position, grams: measured, portions }));
    }
  }
  for (const [key, amount] of Object.entries(nutrients)) {
    if (amount === null) delete after.nutrients[key];
    else after.nutrients[key] = amount;
  }
  return { after, problems };
}

/** Düzeltmenin değiştirebildiği sütunlar, Postgres türleriyle. */
const EDITED = {
  day: "date", eaten_at: "text", meal: "text", name: "text", grams: "float8", grams_basis: "text", edible_grams: "float8",
  quantity_text: "text", source: "text", confidence: "text", note: "text",
} as const;

/** Kayıt başına değil toptan yazar: her sorgu ağdan geçer. */
async function overwriteEntries(user: UserTx, changed: { before: Entry; after: Entry }[]) {
  // Yarım kalmış bir emoji JSON'da geçersiz kaçış olur ve bütün yazmayı düşürürdü; düz metin sütununda "\uFFFD" olarak saklanır.
  const rows = JSON.stringify(changed.map(({ after }) => after), (_key, value: unknown) => (typeof value === "string" ? Buffer.from(value).toString() : value));
  const columns = sql.raw(Object.entries(EDITED).map(([name, type]) => `${name} ${type}`).join(", "));
  const values = Object.fromEntries(Object.keys(EDITED).map((name) => [name, sql.raw(`edited.${name}`)]));
  await user.tx
    .update(entries)
    .set(values)
    .from(sql`jsonb_to_recordset(${rows}::jsonb) as edited(id bigint, ${columns})`)
    .where(mine(entries, user, sql`${entries.id} = edited.id`));
  const revalued = changed.filter(({ before, after }) => !isDeepStrictEqual(before.nutrients, after.nutrients)).map(({ after }) => after);
  if (revalued.length === 0) return;
  await user.tx.delete(entryNutrients).where(inArray(entryNutrients.entry_id, revalued.map(({ id }) => id)));
  await writeNutrients(user, new Map(revalued.map(({ id, nutrients }) => [id, Object.entries(nutrients)])));
}

/** Tek ve toplu düzeltmenin ortak işi. Tek düzeltmede sorunların ve uyarıların sırası (`position`) yoktur. */
function applyEdits(user: UserDb, context: WriteContext, input: unknown, edits: Edit[], { single = false } = {}): Promise<EntriesResult> {
  return write(user, context, "update_entries", input, async ({ user, now, record }) => {
    const found = new Map((await readEntries(user, [...new Set(edits.map(({ id }) => id))])).map((entry) => [entry.id, entry]));
    const settings = await getProfile(user);
    const today = dayOf(now, settings);
    const checkKey = await nutrientKeyChecker(user.tx);
    // Porsiyon yiyeceğin bugünkü porsiyonudur; besinler yine kaydın kendi kopyasından ölçeklenir.
    const portioned = edits.flatMap(({ id, portions }) => (portions === undefined ? [] : (found.get(id)?.food_id ?? [])));
    const library = new Map((await readFoods(user, [...new Set(portioned)])).map((food) => [food.id, food]));
    const seen = new Set<number>();
    const failures: ServiceError[] = [];
    const changed = edits.flatMap((edit, index) => {
      const position = single ? null : index + 1;
      const before = found.get(edit.id);
      if (seen.has(edit.id)) {
        const expected = "listede bir kez geçmeli; bir kaydın bütün değişiklikleri tek düzeltmede verilir";
        failures.push(new ServiceError("invalid_input", [problem({ position, field: "id", received: edit.id, expected })]));
        return [];
      }
      seen.add(edit.id);
      const failure = whyNotActive(before, edit.id, "silinmemiş bir kayıt olmalı; önce geri getirilmeli", position);
      if (failure) failures.push(failure);
      if (failure || !before) return [];
      const { after, problems } = editEntry(before, edit, { settings, today, checkKey, position, food: library.get(before.food_id ?? 0) });
      if (problems.length > 0) failures.push(new ServiceError("invalid_input", problems));
      return [{ edit, position, before, after }];
    });
    const [first] = failures;
    if (first) {
      const isMixed = failures.some(({ code }) => code !== first.code);
      throw new ServiceError(isMixed ? "invalid_input" : first.code, failures.flatMap(({ problems }) => problems));
    }

    await overwriteEntries(user, changed);
    const written = await readEntries(user, edits.map(({ id }) => id));
    await record(
      ...written.map((after) => ({ entity: "entry" as const, entity_id: String(after.id), action: "update" as const, before: found.get(after.id), after })),
    );

    const measures = await readMeasures(user);
    const warnings = changed.flatMap(({ edit, position, before }, index) => {
      const after = written[index] ?? before;
      const known = new Set(entryWarnings(measures, before, today, position).map(({ message }) => message));
      const fresh = entryWarnings(measures, after, today, position).filter(({ message }) => !known.has(message));
      if (before.food_id === null && after.grams !== before.grams && Object.keys(edit.nutrients ?? {}).length === 0) {
        const message = `${positionPrefix(position)}gram değişti, besinler değişmedi: serbest kaydın değerleri gramdan hesaplanmaz`;
        fresh.push({ code: "nutrients_unchanged", position, field: "grams", received: after.grams, message });
      }
      return fresh;
    });
    const days = await summarizeDays(user, [...found.values(), ...written].map(({ day }) => day));
    return { entries: written.map(await entryRounder(user)), warnings, ...days };
  });
}

/** Düzeltmelerin hepsini ya da hiçbirini yazar. */
export async function updateEntries(user: UserDb, context: WriteContext, input: z.input<typeof updateEntriesInput>): Promise<EntriesResult> {
  return applyEdits(user, context, input, parseInput(updateEntriesInput, input).entries);
}

/** Sitenin tek kayıtlık düzeltmesi: aynı kurallar, sırası olmayan sorunlar ve tek kayıtlık yanıt. */
export async function updateEntry(user: UserDb, context: WriteContext, input: z.input<typeof updateEntryInput>): Promise<EntryResult> {
  const { entries, ...rest } = await applyEdits(user, context, input, [parseInput(updateEntryInput, input)], { single: true });
  const [entry] = entries;
  if (!entry) throw new Error("Düzeltilen kayıt geri okunamadı");
  return { entry, ...rest };
}

export const entryIdInput = strictObject({ id: rowId });

/** Yumuşak siler: kayıt özetlerden ve varsayılan listeden düşer, veritabanında kalır. */
export async function deleteEntry(user: UserDb, context: WriteContext, input: z.input<typeof entryIdInput>): Promise<EntryResult> {
  const { id } = parseInput(entryIdInput, input);
  return write(user, context, "delete_entry", input, async ({ user, now, record }) => {
    const [before] = await readEntries(user, [id]);
    const failure = whyNotActive(before, id, "silinmemiş bir kayıt olmalı; bu kayıt zaten silinmiş");
    if (failure || !before) throw failure;
    const after = { ...before, deleted_at: now.toISOString() };
    await user.tx.update(entries).set({ deleted_at: after.deleted_at }).where(mine(entries, user, eq(entries.id, id)));
    await record({ entity: "entry", entity_id: String(id), action: "delete", before, after });
    return { entry: (await entryRounder(user))(after), warnings: [], ...(await summarizeDays(user, [after.day])) };
  });
}

export async function restoreEntry(user: UserDb, context: WriteContext, input: z.input<typeof entryIdInput>): Promise<EntryResult> {
  const { id } = parseInput(entryIdInput, input);
  return write(user, context, "restore_entry", input, async ({ user, record }) => {
    const [before] = await readEntries(user, [id]);
    if (!before) throw notFound("kayıt", "id", id);
    if (before.deleted_at === null) {
      throw new ServiceError("conflict", [problem({ field: "id", received: id, expected: "silinmiş bir kayıt olmalı" })]);
    }
    const after = { ...before, deleted_at: null };
    await user.tx.update(entries).set({ deleted_at: null }).where(mine(entries, user, eq(entries.id, id)));
    await record({ entity: "entry", entity_id: String(id), action: "restore", before, after });
    return { entry: (await entryRounder(user))(after), warnings: [], ...(await summarizeDays(user, [after.day])) };
  });
}

export const listEntriesInput = strictObject({
  date_from: isoDate.optional().describe("İlk gün, dahil"),
  date_to: isoDate.optional().describe("Son gün, dahil"),
  meal: oneOf(MEALS).optional(),
  query: z.string("metin olmalı").optional().describe("Ad, miktar metni ya da notta aranır"),
  include_deleted: z.boolean("true ya da false olmalı").default(false).describe("Silinmiş kayıtlar da gelsin"),
  limit: pageLimit,
  offset: pageOffset,
}).refine(({ date_from, date_to }) => !date_from || !date_to || date_from <= date_to, notBefore);

type Placed = Pick<Entry, "id" | "day" | "eaten_at">;
const instantOf = ({ eaten_at }: Placed) => (eaten_at === null ? Number.POSITIVE_INFINITY : Date.parse(eaten_at));

/**
 * Zamanlar metin olarak değil an olarak karşılaştırılır, saat dilimi farkları değişebilir. Sıralama burada yapılır:
 * Postgres 16 saatten büyük bir farkı ("+18:00") çevirirken hata verir ve bütün liste düşerdi.
 */
const newestDayFirst = (a: Placed, b: Placed) => {
  if (a.day !== b.day) return a.day < b.day ? 1 : -1;
  const [first, second] = [instantOf(a), instantOf(b)];
  return first === second ? a.id - b.id : first - second;
};

/** Kayıtlar, en yeni gün başta; gün içinde yenme sırasıyla, saati bilinmeyenler sonda. */
export async function listEntries(
  user: UserData,
  input: z.input<typeof listEntriesInput> = {},
): Promise<{ entries: ShownEntry[]; total: number }> {
  const { date_from, date_to, meal, query, include_deleted, limit, offset } = parseInput(listEntriesInput, input);
  const wanted = query === undefined ? undefined : normalizeText(query);
  if (wanted === "") return { entries: [], total: 0 };

  return read(user, async (user) => {
    const rows = await user.tx
      .select({ id: entries.id, day: entries.day, eaten_at: entries.eaten_at, name: entries.name, quantity_text: entries.quantity_text, note: entries.note })
      .from(entries)
      .where(
        mine(
          entries,
          user,
          date_from === undefined ? undefined : gte(entries.day, date_from),
          date_to === undefined ? undefined : lte(entries.day, date_to),
          meal && eq(entries.meal, meal),
          include_deleted ? undefined : isNull(entries.deleted_at),
        ),
      );
    const ids = rows
      .filter(
        ({ name, quantity_text, note }) =>
          wanted === undefined || matchesWords(wanted, normalizeText([name, quantity_text, note].join(" "))),
      )
      .sort(newestDayFirst)
      .map(({ id }) => id);
    const found = await readEntries(user, ids.slice(offset, offset + limit));
    return { entries: found.map(await entryRounder(user)), total: ids.length };
  });
}
