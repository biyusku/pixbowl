import { type AnyColumn, asc, eq, sql } from "drizzle-orm";
import * as z from "zod";
import type { Reader } from "../db/client.ts";
import { nutrients } from "../db/nutrition-schema.ts";
import { type Problem, problem, ServiceError } from "./errors.ts";
import { isWater, withoutWater } from "./water-nutrient.ts";

export type Nutrient = Omit<typeof nutrients.$inferSelect, "sort_order" | "active">;

/**
 * Besin anahtarına göre sıra. Metnin sırası sunucunun yerel ayarına bağlıdır; "C" her makinede aynıdır.
 * Yanıtlardaki `nutrients` nesnesinin alan sırası da buradan gelir.
 */
export const byKey = (column: AnyColumn) => sql`${column} collate "C"`;

/** Takip edilen besinler, görünme sırasıyla. */
export function listNutrients(db: Reader): Promise<Nutrient[]> {
  return db
    .select({
      key: nutrients.key,
      name: nutrients.name,
      unit: nutrients.unit,
      group: nutrients.group,
      decimals: nutrients.decimals,
    })
    .from(nutrients)
    .where(eq(nutrients.active, true))
    .orderBy(asc(nutrients.sort_order), byKey(nutrients.key));
}

/** Tabloda olmayan besin anahtarı için, geçerli anahtarları da söyleyen hata. Anahtar geçerliyse null. */
export type KeyChecker = (key: string, at: { position?: number | null; field: string; received: unknown }) => Problem | null;

export const nutrientKeyChecker = async (db: Reader): Promise<KeyChecker> => checkerFor(await listNutrients(db));

/** Kayda ve yiyeceğe yazılan besinler için: su da tanınır ama yazılmaz, nereye yazılacağı söylenir. */
export async function writtenKeyChecker(db: Reader): Promise<KeyChecker> {
  const checkKey = checkerFor(withoutWater(await listNutrients(db)));
  return (key, at) => (isWater({ key }) ? problem({ ...at, expected: "verilmemeli: içilen su log_water ile kaydedilir" }) : checkKey(key, at));
}

function checkerFor(nutrients: Nutrient[]): KeyChecker {
  const keys = nutrients.map((nutrient) => nutrient.key);
  const known = new Set(keys);
  return (key, at) =>
    known.has(key) ? null : problem({ ...at, expected: `bilinmeyen besin; geçerli anahtarlar: ${keys.join(", ")}` });
}

const keyList = "1 ile 100 arasında besin anahtarı içeren liste olmalı";
/** Okumayı belli besinlerle sınırlayan ortak girdi alanı. */
export const nutrientKeys = z
  .array(z.string("besin anahtarı olmalı"), keyList)
  .min(1, keyList)
  .max(100, keyList)
  .optional()
  .describe('Yalnızca bu besinler, örnek: ["energy", "protein"]. Verilmezse hepsi');

/** İstenen besinler, görünme sırasıyla; istenmediyse hepsi. Bilinmeyen anahtar hatadır. */
export async function pickNutrients(db: Reader, keys: string[] | undefined): Promise<Nutrient[]> {
  const checkKey = await nutrientKeyChecker(db);
  const problems = (keys ?? []).flatMap((key, index): Problem[] => {
    const unknown = checkKey(key, { field: `nutrient_keys.${index}`, received: key });
    return unknown ? [unknown] : [];
  });
  if (problems.length > 0) throw new ServiceError("invalid_input", problems);
  return (await listNutrients(db)).filter(({ key }) => keys === undefined || keys.includes(key));
}
