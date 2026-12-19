import { inArray } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { CONFIDENCES, entries, entryNutrients, MEALS, SOURCES } from "../db/nutrition-schema.ts";
import { type DaySettings, dayOf } from "./day.ts";
import { ServiceError } from "./errors.ts";
import { oneOf, parseInput, positiveNumber, requiredText, strictObject } from "./input.ts";
import { knownValues, nutrientValues, unknownKeyProblems } from "./nutrient-values.ts";
import { nutrientKeyChecker } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { roundAmount } from "./round.ts";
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
  name: requiredText(200),
  grams: positiveNumber.nullish(),
  quantity_text: requiredText(200).nullish().describe('Serbest metin miktar, örnek: "2 küçük paket"'),
  nutrients: nutrientValues
    .refine((values) => knownValues(values).length > 0, "en az bir besinin miktarını içermeli")
    .describe("Kaydın toplam besin değerleri (100 gram başına değil). Bilinmeyen besin yazılmaz"),
  source: oneOf(SOURCES),
  confidence: oneOf(CONFIDENCES),
  note: requiredText(1000).nullish(),
};
const newEntry = strictObject(entryFields);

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

/** Kayıtların hepsini ya da hiçbirini yazar. */
export function createEntries(
  db: Db,
  context: WriteContext,
  input: z.input<typeof createEntriesInput>,
): { entries: Entry[] } {
  const list = parseInput(createEntriesInput, input, "entries").entries;
  return write(db, context, "create_entries", input, ({ tx, actor, record }) => {
    const settings = getProfile(tx);
    const checkKey = nutrientKeyChecker(tx);
    const problems = list.flatMap((entry, index) =>
      unknownKeyProblems(checkKey, entry.nutrients, { position: index + 1, field: "nutrients" }),
    );
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    const ids = list.map((entry) => {
      const { nutrients, eaten_at, grams, ...fields } = entry;
      const { id } = tx
        .insert(entries)
        .values({
          ...fields,
          ...placeInTime(eaten_at, settings),
          ...(grams && { grams, grams_basis: "eaten", edible_grams: grams }),
          created_by: actor,
        })
        .returning({ id: entries.id })
        .get();
      for (const [nutrient_key, amount] of knownValues(nutrients)) {
        tx.insert(entryNutrients).values({ entry_id: id, nutrient_key, amount }).run();
      }
      return id;
    });
    const created = readEntries(tx, ids);
    for (const entry of created) {
      record({ entity: "entry", entity_id: String(entry.id), action: "create", before: null, after: entry });
    }
    return { entries: created.map(roundEntry) };
  });
}
