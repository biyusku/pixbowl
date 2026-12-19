import { inArray } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { CONFIDENCES, entries, entryNutrients, GRAMS_BASES, MEALS, SOURCES } from "../db/nutrition-schema.ts";
import { type DaySettings, dayOf } from "./day.ts";
import { type Problem, problem, ServiceError, type Warning } from "./errors.ts";
import { type Food, readFoods } from "./foods.ts";
import { oneOf, parseInput, positiveNumber, requiredText, rowId, strictObject } from "./input.ts";
import { knownValues, nutrientValues, unknownKeyProblems } from "./nutrient-values.ts";
import { nutrientKeyChecker } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { roundAmount } from "./round.ts";
import { getSummary, type Summary } from "./summary.ts";
import { type WriteContext, write } from "./write.ts";

export type Entry = typeof entries.$inferSelect & { nutrients: Record<string, number> };

const eatenAt =
  "saat dilimli ISO 8601 zamanı (2026-12-19T13:30:00+03:00) ya da yalnızca gün (2026-12-19) olmalı";
const entryFields = {
  eaten_at: z.union(
    // precision -1: saniyesi yazılmamış zaman.
    [z.iso.datetime({ offset: true }), z.iso.datetime({ offset: true, precision: -1 }), z.iso.date()],
    eatenAt,
  ),
  meal: oneOf(MEALS),
  food_id: rowId.nullish().describe("Kütüphanedeki yiyecek. Verilirse grams zorunludur, name ve nutrients verilmez"),
  grams: positiveNumber.nullish(),
  grams_basis: oneOf(GRAMS_BASES)
    .nullish()
    .describe("Neyin tartıldığı; verilmezse eaten. with_shell ise sunucu yenebilir oranla çarpar"),
  name: requiredText(200).nullish().describe("Yalnızca serbest kayıtta: nutrients ile birlikte"),
  nutrients: nutrientValues
    .nullish()
    .describe("Yalnızca serbest kayıtta: kaydın toplam değerleri (100 gram başına değil). Bilinmeyen yazılmaz"),
  quantity_text: requiredText(200).nullish().describe('Serbest metin miktar, örnek: "2 küçük paket"'),
  source: oneOf(SOURCES),
  confidence: oneOf(CONFIDENCES),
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

/** Saat verilmediyse kayıt doğrudan o güne aittir; gün sınırı yalnızca saati bilinen kayda uygulanır. */
function placeInTime(eaten_at: string, settings: DaySettings): { day: string; eaten_at: string | null } {
  if (!eaten_at.includes("T")) return { day: eaten_at, eaten_at: null };
  return { day: dayOf(new Date(eaten_at), settings), eaten_at };
}

/** Kayıtları besinleriyle, yuvarlanmadan okur. Sıra, verilen kimliklerin sırasıdır; olmayan atlanır. */
export function readEntries(db: Reader, ids: number[]): Entry[] {
  const byId = new Map<number, Entry>();
  for (const row of db.select().from(entries).where(inArray(entries.id, ids)).all()) {
    byId.set(row.id, { ...row, nutrients: {} });
  }
  for (const { entry_id, nutrient_key, amount } of db
    .select()
    .from(entryNutrients)
    .where(inArray(entryNutrients.entry_id, ids))
    .all()) {
    const entry = byId.get(entry_id);
    if (entry) entry.nutrients[nutrient_key] = amount;
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Dışarı verilen hali. */
function roundEntry(entry: Entry): Entry {
  return {
    ...entry,
    grams: entry.grams && roundAmount(entry.grams),
    edible_grams: entry.edible_grams && roundAmount(entry.edible_grams),
    nutrients: Object.fromEntries(Object.entries(entry.nutrients).map(([key, amount]) => [key, roundAmount(amount)])),
  };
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
function entryWarnings(entry: Entry, today: string, position: number | null): Warning[] {
  const prefix = position === null ? "" : `${position}. kayıt: `;
  const warnings: Warning[] = [];
  const energy = entry.nutrients.energy;
  if (energy !== undefined && energy > HIGH_ENERGY_KCAL) {
    const received = roundAmount(energy);
    const message = `${prefix}tek kayıtta ${HIGH_ENERGY_KCAL} kcal üstü, gelen: ${received}`;
    warnings.push({ code: "high_energy", position, field: "nutrients.energy", received, message });
  }
  if (entry.day > today) {
    const message = `${prefix}kayıt ileri bir güne yazıldı: ${entry.day}, bugün: ${today}`;
    warnings.push({ code: "future_day", position, field: "eaten_at", received: entry.eaten_at ?? entry.day, message });
  }
  return warnings;
}

/** Yazmadan etkilenen günlerin güncel özeti, tarih sırasıyla; ikinci bir okuma gerekmesin diye döner. */
function summarizeDays(db: Reader, days: string[]): Summary[] {
  return [...new Set(days)].sort().map((date) => getSummary(db, { period: "day", date }));
}

/** Kayıtların hepsini ya da hiçbirini yazar. */
export function createEntries(
  db: Db,
  context: WriteContext,
  input: z.input<typeof createEntriesInput>,
): { entries: Entry[]; warnings: Warning[]; day_summaries: Summary[] } {
  const list = parseInput(createEntriesInput, input, "entries").entries;
  return write(db, context, "create_entries", input, ({ tx, now, actor, record }) => {
    const settings = getProfile(tx);
    const checkKey = nutrientKeyChecker(tx);
    const library = new Map(
      readFoods(tx, [...new Set(list.flatMap((entry) => entry.food_id ?? []))]).map((food) => [food.id, food]),
    );
    const problems: Problem[] = [];
    const prepared = list.map((entry, index) => {
      const position = index + 1;
      problems.push(...unknownKeyProblems(checkKey, entry.nutrients ?? {}, { position, field: "nutrients" }));
      if (entry.food_id == null) return { entry, measured: measureFree(entry) };
      const food = library.get(entry.food_id);
      const basis = entry.grams_basis ?? "eaten";
      if (!food) {
        const expected = "kütüphanede var olan bir yiyecek olmalı";
        problems.push(problem({ position, field: "food_id", received: entry.food_id, expected }));
      } else if (basis === "with_shell" && food.edible_ratio === null) {
        problems.push(problem({ position, field: "grams_basis", received: basis, expected: noEdibleRatio }));
      } else {
        return { entry, measured: measureFood(food, entry.grams ?? 0, basis) };
      }
      return { entry, measured: measureFree(entry) };
    });
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    const ids = prepared.map(({ entry, measured: { nutrients, ...measured } }) => {
      const { id } = tx
        .insert(entries)
        .values({
          ...placeInTime(entry.eaten_at, settings),
          ...measured,
          meal: entry.meal,
          food_id: entry.food_id,
          quantity_text: entry.quantity_text,
          source: entry.source,
          confidence: entry.confidence,
          note: entry.note,
          created_by: actor,
        })
        .returning({ id: entries.id })
        .get();
      for (const [nutrient_key, amount] of nutrients) {
        tx.insert(entryNutrients).values({ entry_id: id, nutrient_key, amount }).run();
      }
      return id;
    });
    const created = readEntries(tx, ids);
    for (const entry of created) {
      record({ entity: "entry", entity_id: String(entry.id), action: "create", before: null, after: entry });
    }
    const today = dayOf(now, settings);
    return {
      entries: created.map(roundEntry),
      warnings: created.flatMap((entry, index) => entryWarnings(entry, today, index + 1)),
      day_summaries: summarizeDays(
        tx,
        created.map((entry) => entry.day),
      ),
    };
  });
}
