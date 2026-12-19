import { asc, eq } from "drizzle-orm";
import type { Reader } from "../db/client.ts";
import { nutrients } from "../db/nutrition-schema.ts";

export type Nutrient = Omit<typeof nutrients.$inferSelect, "sort_order" | "active">;

/** Takip edilen besinler, görünme sırasıyla. */
export function listNutrients(db: Reader): Nutrient[] {
  return db
    .select({ key: nutrients.key, name: nutrients.name, unit: nutrients.unit, group: nutrients.group })
    .from(nutrients)
    .where(eq(nutrients.active, true))
    .orderBy(asc(nutrients.sort_order), asc(nutrients.key))
    .all();
}
