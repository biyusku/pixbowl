import { asc, eq } from "drizzle-orm";
import * as z from "zod";
import type { Reader } from "../db/client.ts";
import { nutrients } from "../db/nutrition-schema.ts";
import { type Problem, problem, ServiceError } from "./errors.ts";

export type Nutrient = Omit<typeof nutrients.$inferSelect, "sort_order" | "active">;

/** Takip edilen besinler, görünme sırasıyla. */
export function listNutrients(db: Reader): Nutrient[] {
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
    .orderBy(asc(nutrients.sort_order), asc(nutrients.key))
    .all();
}

/** Tabloda olmayan besin anahtarı için, geçerli anahtarları da söyleyen hata. Anahtar geçerliyse null. */
export function nutrientKeyChecker(db: Reader) {
  const keys = listNutrients(db).map((nutrient) => nutrient.key);
  const known = new Set(keys);
  return (key: string, at: { position?: number | null; field: string; received: unknown }): Problem | null =>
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
export function pickNutrients(db: Reader, keys: string[] | undefined): Nutrient[] {
  const checkKey = nutrientKeyChecker(db);
  const problems = (keys ?? []).flatMap((key, index): Problem[] => {
    const unknown = checkKey(key, { field: `nutrient_keys.${index}`, received: key });
    return unknown ? [unknown] : [];
  });
  if (problems.length > 0) throw new ServiceError("invalid_input", problems);
  return listNutrients(db).filter(({ key }) => keys === undefined || keys.includes(key));
}
