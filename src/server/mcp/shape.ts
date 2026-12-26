/**
 * Servis yanıtının modele giden kısa hali. Her yazma yanıtı sohbetin bağlamına girdiği için boş alanlar
 * ve tekrarlar atılır. Değişmeyen kural: "veri yok" ile "sıfır" hiçbir yerde karışmaz.
 */
import * as z from "zod";
import type { CreatedEntries, EntriesResult, Entry, ShownEntry } from "../services/entries.ts";
import type { Warning } from "../services/errors.ts";
import { portionValues, type WrittenFood } from "../services/food-writes.ts";
import type { Food } from "../services/foods.ts";
import type { Nutrient } from "../services/nutrients.ts";
import { preciseRounder } from "../services/round.ts";
import { STATUSES } from "../services/status.ts";
import type { Summary } from "../services/summary.ts";
import { type NutrientSummary, remainingOf } from "../services/totals.ts";
import { TARGET_TYPES } from "../db/nutrition-schema.ts";
import { shorten } from "./tool.ts";

/** Değeri null olan alanları atar; atılan alanın "yok" demek olduğu yerlerde kullanılır. */
export function withoutNulls<T extends object>(value: T): { [Key in keyof T]?: NonNullable<T[Key]> } {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null)) as never;
}

const target = z.object({ amount: z.number(), type: z.enum(TARGET_TYPES) });
export const nutrientLine = z.object({
  key: z.string(),
  unit: z.string(),
  total: z.number().nullable(),
  entries_with_data: z.number(),
  target: target.optional(),
  remaining: z.number().optional(),
  target_percent: z.number().optional(),
  status: z.enum(STATUSES).optional(),
});

/** @param oneDay Kalan yalnızca tek günde yazılır: hedef günlüktür, dönemin toplamından çıkarılamaz. */
export function toNutrientLine(nutrient: NutrientSummary, oneDay = true): z.input<typeof nutrientLine> {
  const { key, unit, total, entries_with_data, target, target_percent, status } = nutrient;
  return {
    key,
    unit,
    total,
    entries_with_data,
    ...withoutNulls({
      target: target && { amount: target.amount, type: target.type },
      remaining: oneDay ? remainingOf(nutrient) : null,
      target_percent,
      status,
    }),
  };
}

const daySummary = z.object({
  date: z.string(),
  entry_count: z.number(),
  low_confidence_energy_percent: z.number().nullable(),
  nutrients: z.array(nutrientLine),
});

/** Yazan kayıt araçlarının ortak yanıtı: etkilenen günler ve uyarılar. */
export const writeResult = {
  day_summaries: z.array(daySummary),
  days_without_summary: z.array(z.string()).optional(),
  warnings: z.array(
    z.object({
      code: z.string(),
      position: z.number().nullable(),
      field: z.string(),
      received: z.unknown(),
      message: z.string(),
    }),
  ),
  omitted_warnings: z.number().optional(),
};

const MAX_WARNINGS = 20;

export function toWarnings(warnings: Warning[]) {
  const rest = warnings.length - MAX_WARNINGS;
  return { warnings: warnings.slice(0, MAX_WARNINGS).map(shorten), ...(rest > 0 && { omitted_warnings: rest }) };
}

/**
 * Kullanıcıya "bugün şuradasın" demeye yetecek kadarı: makrolar her zaman (verisi yoksa total null),
 * ötekilerden yalnızca üst sınırı aşanlar. Besinler adıyla değil grubuyla seçilir; grup veridir.
 */
function toDaySummary(summary: Summary): z.input<typeof daySummary> {
  return {
    date: summary.date_from,
    entry_count: summary.entry_count,
    low_confidence_energy_percent: summary.low_confidence_energy.percent,
    nutrients: summary.nutrients
      .filter((nutrient) => nutrient.group === "macro" || nutrient.status === "over")
      .map((nutrient) => toNutrientLine(nutrient)),
  };
}

export function toWriteResult({ day_summaries, days_without_summary, warnings }: Omit<EntriesResult, "entries">) {
  return {
    day_summaries: day_summaries.map(toDaySummary),
    ...(days_without_summary && { days_without_summary }),
    ...toWarnings(warnings),
  };
}

export const entryLine = z.object({
  id: z.number(),
  day: z.string(),
  meal: z.string(),
  name: z.string(),
  food_id: z.number().optional(),
  grams: z.number().optional(),
  edible_grams: z.number().optional(),
  energy: z.number().nullable(),
});

/** Yazılan kaydı tanımaya yeten tek satır. Yenen gram yalnızca tartılandan farklıysa yazılır. */
export function toEntryLine(entry: Entry): z.input<typeof entryLine> {
  const { id, day, meal, name, food_id, grams, nutrients } = entry;
  const edible_grams = entry.edible_grams === grams ? null : entry.edible_grams;
  return {
    id,
    day,
    meal,
    name: shortName(name),
    ...withoutNulls({ food_id, grams, edible_grams }),
    energy: nutrients.energy ?? null,
  };
}

export const suggestionResult = {
  save_to_library: z.array(z.object({ entry_id: z.number(), name: z.string(), days: z.number() })).optional(),
};

/** Öneri yoksa alan da yoktur. */
export const toSuggestionResult = ({ save_to_library }: CreatedEntries): z.input<z.ZodObject<typeof suggestionResult>> =>
  save_to_library ? { save_to_library: save_to_library.map((suggestion) => ({ ...suggestion, name: shortName(suggestion.name) })) } : {};

/** Makro grubunun değerleri; verisi olmayan null. Grup veridir, besin adı koda yazılmaz. */
export const macroValues = z.record(z.string(), z.number().nullable());

export function toMacros(nutrients: Nutrient[], values: Record<string, number>): z.input<typeof macroValues> {
  return Object.fromEntries(
    nutrients.filter((nutrient) => nutrient.group === "macro").map(({ key }) => [key, values[key] ?? null]),
  );
}

/** Bir sayfanın satırlarının yanıtta tuttuğu yer. Yanıtın tamamı 100.000 karakterin altında kalır. */
const PAGE_BUDGET = 90_000;

/** Satır iki kez gider: yapı olarak ve metnin içinde, tırnakları bir daha kaçışlanmış halde. */
function sizeInResult(row: unknown) {
  const json = JSON.stringify(row);
  return json.length + JSON.stringify(json).length;
}

/** Düzeltilen kayıtların tuttuğu yer; kalanı günlerin özeti ve uyarılarındır. */
const EDITS_BUDGET = 55_000;
export const editResult = {
  entries: z.array(
    entryLine
      .omit({ energy: true })
      .extend({ macros: macroValues.optional(), nutrients: z.record(z.string(), z.number().nullable()).optional() }),
  ),
  details_omitted_for: z.array(z.number()).optional(),
};
type EditLine = z.input<(typeof editResult)["entries"]>[number];

/** Uzun adın baştan bu kadarı, satırı tanımaya yeter. */
const shortName = (name: string) => (name.length > 60 ? `${name.slice(0, 60)}…` : name);

/**
 * Satırları hep yazar, ayrıntıları sırayla ve bütçeye sığdığı kadar ekler; ayrıntısı atılanların kimliklerini söyler.
 * `details`, önce en gereklisi; satırın o ayrıntısı yoksa null verir.
 */
function withDetails<Line extends { id: number }>(lines: Line[], budget: number, ...details: ((index: number) => Partial<Line> | null)[]) {
  let size = lines.reduce((total, line) => total + sizeInResult(line), 0);
  const omitted = new Set<number>();
  for (const detailOf of details) {
    for (const [index, line] of lines.entries()) {
      const detail = detailOf(index);
      if (!detail || omitted.has(line.id)) continue;
      const added = sizeInResult(detail);
      if (size + added > budget) omitted.add(line.id);
      else {
        size += added;
        Object.assign(line, detail);
      }
    }
  }
  const ids = lines.map(({ id }) => id).filter((id) => omitted.has(id));
  return { lines, ...(ids.length > 0 && { details_omitted_for: ids }) };
}

/**
 * Düzeltilen kaydın kısa satırı, makroları (kalori de oradadır) ve yalnızca o düzeltmede verilen besinlerin son hali;
 * bilinmiyor yapılan null. Satırlar hep yazılır; sığmayan ayrıntı atılır, önce besinler, ve kimlikleri söylenir.
 */
export function toEditResult(tracked: Nutrient[], edits: { nutrients?: object }[], written: ShownEntry[]): z.input<z.ZodObject<typeof editResult>> {
  const entries = written.map((entry): EditLine => {
    const { energy: _energy, ...line } = toEntryLine(entry);
    return line;
  });
  const { lines, ...omitted } = withDetails(
    entries,
    EDITS_BUDGET,
    (index) => ({ macros: toMacros(tracked, written[index]?.nutrients ?? {}) }),
    (index) => {
      const nutrients = valuesOf(edits[index]?.nutrients, written[index]?.precise_nutrients ?? {});
      return nutrients && { nutrients };
    },
  );
  return { entries: lines, ...omitted };
}

/** Çağrıda verilen besinlerin son hali; hiç besin verilmediyse yok. Bilinmiyor yapılan null. */
function valuesOf(given: object | undefined, values: Record<string, number>): Record<string, number | null> | null {
  const keys = Object.keys(given ?? {});
  return keys.length === 0 ? null : Object.fromEntries(keys.map((key) => [key, values[key] ?? null]));
}

/** Yiyeceğin 100 gramlık ve porsiyonluk değerleri. Çevrilmiş değer küsuratlı durur; kaydınki gibi yuvarlanır. */
export function foodValues(tracked: Nutrient[]) {
  const round = preciseRounder(tracked);
  const rounded = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([key, amount]) => [key, round(key, amount)]));
  return (food: Food) => {
    const portion = portionValues(food);
    return { per100g: rounded(food.nutrients_per_100g), perPortion: portion && rounded(portion) };
  };
}

/** Yazılan yiyeceklerin tuttuğu yer; kalanı uyarılarındır. */
const FOODS_BUDGET = 60_000;
const nutrientMap = z.record(z.string(), z.number().nullable());
export const foodsResult = {
  foods: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      brand: z.string().optional(),
      default_portion_g: z.number().optional(),
      removed: z.literal(true).optional(),
      macros_per_portion: macroValues.optional(),
      macros_per_100g: macroValues.optional(),
      nutrients_per_portion: nutrientMap.optional(),
      nutrients_per_100g: nutrientMap.optional(),
      incomplete_nutrients: z.array(z.string()).optional(),
    }),
  ),
  details_omitted_for: z.array(z.number()).optional(),
};
type FoodLine = z.input<(typeof foodsResult)["foods"]>[number];

/** Yazılan yiyeceğin kısa satırı, bir porsiyonunun (yoksa 100 gramının) makroları ve bu çağrıda verilen besinler, verildikleri biçimde. */
export function toFoodsResult(
  tracked: Nutrient[],
  given: { nutrients_per_100g?: object; nutrients_per_portion?: object }[],
  written: WrittenFood[],
): z.input<z.ZodObject<typeof foodsResult>> {
  const valuesIn = foodValues(tracked);
  const values = written.map(valuesIn);
  const foods = written.map(({ id, name, brand, default_portion_g, deleted_at }): FoodLine => ({
    id,
    name: shortName(name),
    ...withoutNulls({ brand: brand && shortName(brand), default_portion_g, removed: deleted_at === null ? null : (true as const) }),
  }));
  const { lines, ...omitted } = withDetails(
    foods,
    FOODS_BUDGET,
    (index) => {
      const incomplete = written[index]?.incomplete_nutrients;
      return incomplete ? { incomplete_nutrients: incomplete } : null;
    },
    (index) => {
      const { per100g = {}, perPortion = null } = values[index] ?? {};
      return perPortion ? { macros_per_portion: toMacros(tracked, perPortion) } : { macros_per_100g: toMacros(tracked, per100g) };
    },
    (index) => {
      const { per100g = {}, perPortion = null } = values[index] ?? {};
      const nutrients_per_100g = valuesOf(given[index]?.nutrients_per_100g, per100g);
      const nutrients_per_portion = valuesOf(given[index]?.nutrients_per_portion, perPortion ?? {});
      return nutrients_per_100g ? { nutrients_per_100g } : nutrients_per_portion && { nutrients_per_portion };
    },
  );
  return { foods: lines, ...omitted };
}

/** Kaydın bütün alanları; boş olanlar yazılmaz. Besinler ayrı verilir çünkü iki biçimi vardır. */
export const entryFields = z.object({
  id: z.number(),
  day: z.string(),
  eaten_at: z.string().optional(),
  meal: z.string(),
  name: z.string(),
  food_id: z.number().optional(),
  grams: z.number().optional(),
  grams_basis: z.string().optional(),
  edible_grams: z.number().optional(),
  quantity_text: z.string().optional(),
  source: z.string(),
  confidence: z.string(),
  note: z.string().optional(),
  deleted_at: z.string().optional(),
});

export function toEntryFields(entry: Entry): z.input<typeof entryFields> {
  const { id, day, meal, name, source, confidence, eaten_at, food_id, grams, quantity_text, note, deleted_at } = entry;
  const withShell = entry.grams_basis === "with_shell";
  return {
    id,
    day,
    meal,
    name,
    source,
    confidence,
    ...withoutNulls({ eaten_at, food_id, grams, quantity_text, note, deleted_at }),
    ...(withShell && withoutNulls({ grams_basis: entry.grams_basis, edible_grams: entry.edible_grams })),
  };
}

export const pageInfo = { total: z.number(), next_offset: z.number().nullable() };

/** İstenen sayfadan bütçeye sığan kadarı. Kalan ya da sonraki sayfa varsa `next_offset` doludur. */
export function fitPage<T>(rows: T[], { offset, total }: { offset: number; total: number }) {
  let size = 0;
  const overflow = rows.findIndex((row, index) => {
    size += sizeInResult(row);
    return size > PAGE_BUDGET && index > 0;
  });
  const page = overflow === -1 ? rows : rows.slice(0, overflow);
  const next = offset + page.length;
  return { rows: page, total, next_offset: page.length > 0 && next < total ? next : null };
}
