import { eq, gte, inArray, isNull, lte } from "drizzle-orm";
import * as z from "zod";
import { mine, read, type UserData, type UserDb, type UserTx, withoutOwner } from "../db/user.ts";
import { CONFIDENCES, entries, entryNutrients, GRAMS_BASES, MEALS, SOURCES } from "../db/nutrition-schema.ts";
import { requireRoom } from "./capacity.ts";
import { calendarDay, type DaySettings, dayOf } from "./day.ts";
import { notFound, type Problem, problem, ServiceError, type Warning } from "./errors.ts";
import { type Food, readFoods } from "./foods.ts";
import { FIRST_DAY, isoDate, notBefore, notEmpty, oneOf, pageLimit, pageOffset, parseInput, positiveNumber, requiredText, rowId, sourceMeaning, strictObject, zonedTime } from "./input.ts";
import { knownValues, nutrientValues, scaledValueProblems, unknownKeyProblems } from "./nutrient-values.ts";
import { byKey, listNutrients, nutrientKeyChecker } from "./nutrients.ts";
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
  food_id: rowId.nullish().describe("Kütüphanedeki yiyecek. Verilirse grams zorunludur, name ve nutrients verilmez"),
  grams: positiveNumber.nullish().describe(gramsMeaning),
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

/** İki biçim vardır: kütüphaneden (food_id, grams) ya da serbest (name, nutrients). */
const newEntry = strictObject(entryFields).superRefine((entry, ctx) => {
  const reject = (field: keyof typeof entryFields, message: string) =>
    ctx.addIssue({ code: "custom", path: [field], message });
  if (entry.food_id != null) {
    if (entry.grams == null) reject("grams", "food_id ile birlikte pozitif sayı olarak verilmeli");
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
  grams_basis: oneOf(GRAMS_BASES).optional().describe("Neyin tartıldığı"),
  nutrients: nutrientValues
    .optional()
    .describe("Yalnızca verilen besinler değişir, null o değeri bilinmiyor yapar. grams ile gelirse yeni gramın değerleridir"),
  quantity_text: entryFields.quantity_text,
  source: entryFields.source.optional(),
  confidence: entryFields.confidence.optional(),
  note: entryFields.note,
}).refine(({ id: _id, ...patch }) => notEmpty(patch), "id dışında en az bir alan içermeli");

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
  // Aynı an yeniden gönderilirse gün, o zamanki ayarla belirlenmiş haliyle kalır.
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

/** Mümkün ama sıra dışı değerler. Kayıt yine de yazılır. */
function entryWarnings(measures: Measures, entry: Entry, today: string, position: number | null): Warning[] {
  const prefix = position === null ? "" : `${position}. kayıt: `;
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

/** Yazmadan etkilenen günlerin güncel özeti, tarih sırasıyla; ikinci bir okuma gerekmesin diye döner. */
async function summarizeDays(user: UserTx, days: string[]): Promise<Summary[]> {
  const summaries: Summary[] = [];
  for (const date of [...new Set(days)].sort()) summaries.push(await getSummary(user, { period: "day", date }));
  return summaries;
}

/** Kayıtların hepsini ya da hiçbirini yazar. */
export async function createEntries(
  user: UserDb,
  context: WriteContext,
  input: z.input<typeof createEntriesInput>,
): Promise<{ entries: ShownEntry[]; warnings: Warning[]; day_summaries: Summary[] }> {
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
      if (!food) {
        const expected = "kütüphanede var olan bir yiyecek olmalı";
        problems.push(problem({ position, field: "food_id", received: entry.food_id, expected }));
      } else if (basis === "with_shell" && food.edible_ratio === null) {
        problems.push(problem({ position, field: "grams_basis", received: basis, expected: noEdibleRatio }));
      } else {
        const grams = entry.grams ?? 0;
        const measured = measureFood(food, grams, basis);
        problems.push(...scaledValueProblems(measured.nutrients, { position, grams }));
        return { entry, time, measured };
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
      day_summaries: await summarizeDays(
        user,
        created.map((entry) => entry.day),
      ),
    };
  });
}

export type EntryResult = { entry: ShownEntry; warnings: Warning[]; day_summaries: Summary[] };

async function activeEntry(user: UserTx, id: number, ifDeleted = "silinmemiş bir kayıt olmalı; önce geri getirilmeli"): Promise<Entry> {
  const [entry] = await readEntries(user, [id]);
  if (!entry) throw notFound("kayıt", "id", id);
  if (entry.deleted_at !== null) {
    throw new ServiceError("conflict", [problem({ field: "id", received: id, expected: ifDeleted })]);
  }
  return entry;
}

/**
 * Yalnızca verilen alanlar değişir. Kütüphane kaydında gram ya da tartım biçimi değişince besinler,
 * yiyeceğin şimdiki değerlerinden değil kaydın kendi kopyasından, yenen gramın oranıyla hesaplanır.
 */
export async function updateEntry(user: UserDb, context: WriteContext, input: z.input<typeof updateEntryInput>): Promise<EntryResult> {
  const { id, eaten_at, day, grams, grams_basis, nutrients = {}, ...fields } = parseInput(updateEntryInput, input);
  return write(user, context, "update_entry", input, async ({ user, now, record }) => {
    const before = await activeEntry(user, id);
    const settings = await getProfile(user);
    const today = dayOf(now, settings);
    const problems = unknownKeyProblems(await nutrientKeyChecker(user.tx), nutrients, { field: "nutrients" });
    const fromLibrary = before.food_id !== null;
    if (grams_basis === "with_shell" && before.edible_ratio === null) {
      const expected = fromLibrary ? noEdibleRatio : "serbest kayıtta eaten olmalı, yenebilir oran yalnızca kütüphanede var";
      problems.push(problem({ field: "grams_basis", received: grams_basis, expected }));
    }
    const changes: Partial<typeof entries.$inferInsert> = { ...fields };
    if (eaten_at !== undefined || day !== undefined) {
      const time = moveInTime(before, { eaten_at, day }, settings);
      problems.push(...dayProblems(time, { eaten_at, day }, settings, today, null));
      Object.assign(changes, time);
    }

    let values = { ...before.nutrients };
    const measured = grams ?? before.grams;
    if (measured !== null && (grams !== undefined || grams_basis !== undefined)) {
      const basis = grams_basis ?? before.grams_basis ?? "eaten";
      const edible_grams = basis === "with_shell" ? measured * (before.edible_ratio ?? Number.NaN) : measured;
      Object.assign(changes, { grams: measured, grams_basis: basis, edible_grams });
      if (fromLibrary && before.edible_grams !== null) {
        const scale = edible_grams / before.edible_grams;
        values = Object.fromEntries(Object.entries(values).map(([key, amount]) => [key, amount * scale]));
        problems.push(...scaledValueProblems(Object.entries(values), { grams: measured }));
      }
    }
    for (const [key, amount] of Object.entries(nutrients)) {
      if (amount === null) delete values[key];
      else values[key] = amount;
    }

    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    if (notEmpty(changes)) await user.tx.update(entries).set(changes).where(mine(entries, user, eq(entries.id, id)));
    await user.tx.delete(entryNutrients).where(eq(entryNutrients.entry_id, id));
    await writeNutrients(user, new Map([[id, Object.entries(values)]]));
    const after = await activeEntry(user, id);
    await record({ entity: "entry", entity_id: String(id), action: "update", before, after });

    const measures = await readMeasures(user);
    const known = new Set(entryWarnings(measures, before, today, null).map((warning) => warning.message));
    const warnings = entryWarnings(measures, after, today, null).filter((warning) => !known.has(warning.message));
    if (!fromLibrary && after.grams !== before.grams && Object.keys(nutrients).length === 0) {
      const message = "gram değişti, besinler değişmedi: serbest kaydın değerleri gramdan hesaplanmaz";
      warnings.push({ code: "nutrients_unchanged", position: null, field: "grams", received: after.grams, message });
    }
    return { entry: (await entryRounder(user))(after), warnings, day_summaries: await summarizeDays(user, [before.day, after.day]) };
  });
}

export const entryIdInput = strictObject({ id: rowId });

/** Yumuşak siler: kayıt özetlerden ve varsayılan listeden düşer, veritabanında kalır. */
export async function deleteEntry(user: UserDb, context: WriteContext, input: z.input<typeof entryIdInput>): Promise<EntryResult> {
  const { id } = parseInput(entryIdInput, input);
  return write(user, context, "delete_entry", input, async ({ user, now, record }) => {
    const before = await activeEntry(user, id, "silinmemiş bir kayıt olmalı; bu kayıt zaten silinmiş");
    const after = { ...before, deleted_at: now.toISOString() };
    await user.tx.update(entries).set({ deleted_at: after.deleted_at }).where(mine(entries, user, eq(entries.id, id)));
    await record({ entity: "entry", entity_id: String(id), action: "delete", before, after });
    return { entry: (await entryRounder(user))(after), warnings: [], day_summaries: await summarizeDays(user, [after.day]) };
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
    return { entry: (await entryRounder(user))(after), warnings: [], day_summaries: await summarizeDays(user, [after.day]) };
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
