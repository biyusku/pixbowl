import { asc, eq } from "drizzle-orm";
import type { Reader } from "../db/client.ts";
import { nutrients } from "../db/nutrition-schema.ts";
import { type Problem, problem } from "./errors.ts";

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
