import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { nutrients } from "./nutrition-schema.ts";

type SeedNutrient = Pick<typeof nutrients.$inferInsert, "key" | "name" | "unit" | "group" | "decimals">;

/**
 * Sıra, listelerde görünme sırasıdır.
 *
 * Ondalık sayısı: bir basamağın günlük hedefin (hedefsizse olağan günlük alımın) en çok %5'i olacağı
 * kadar. 400 mg magnezyumda 1 mg yeter, 1,3 mg B6'da 0,01 mg gerekir. Tahmine dayalı bir günlükte
 * fazlası olmayan bir kesinlik gösterir.
 * Resmî günlük değerler besine değil kişiye bağlıdır: `services/reference-values.ts`.
 */
export const SEED_NUTRIENTS: readonly SeedNutrient[] = [
  { key: "energy", name: "Kalori", unit: "kcal", group: "macro", decimals: 0 },
  { key: "protein", name: "Protein", unit: "g", group: "macro", decimals: 0 },
  { key: "carbs", name: "Karbonhidrat", unit: "g", group: "macro", decimals: 0 },
  { key: "fat", name: "Yağ", unit: "g", group: "macro", decimals: 0 },
  { key: "fiber", name: "Lif", unit: "g", group: "macro", decimals: 0 },
  { key: "vitamin_c", name: "C vitamini", unit: "mg", group: "vitamin", decimals: 0 },
  { key: "vitamin_a", name: "A vitamini", unit: "mcg RAE", group: "vitamin", decimals: 0 },
  { key: "vitamin_d", name: "D vitamini", unit: "mcg", group: "vitamin", decimals: 1 },
  { key: "vitamin_e", name: "E vitamini", unit: "mg", group: "vitamin", decimals: 1 },
  { key: "vitamin_b12", name: "B12", unit: "mcg", group: "brain", decimals: 1 },
  { key: "folate", name: "Folat", unit: "mcg", group: "vitamin", decimals: 0 },
  { key: "calcium", name: "Kalsiyum", unit: "mg", group: "mineral", decimals: 0 },
  { key: "iron", name: "Demir", unit: "mg", group: "mineral", decimals: 1 },
  { key: "magnesium", name: "Magnezyum", unit: "mg", group: "mineral", decimals: 0 },
  { key: "zinc", name: "Çinko", unit: "mg", group: "mineral", decimals: 1 },
  { key: "potassium", name: "Potasyum", unit: "mg", group: "mineral", decimals: 0 },
  { key: "sodium", name: "Sodyum", unit: "mg", group: "mineral", decimals: 0 },
  { key: "omega3_epa_dha", name: "Omega-3 (EPA+DHA)", unit: "mg", group: "brain", decimals: 0 },
  { key: "choline", name: "Kolin", unit: "mg", group: "brain", decimals: 0 },
  { key: "vitamin_b6", name: "B6", unit: "mg", group: "brain", decimals: 2 },
  { key: "water", name: "Su", unit: "ml", group: "other", decimals: 0 },
  { key: "caffeine", name: "Kafein", unit: "mg", group: "other", decimals: 0 },
  { key: "added_sugar", name: "Eklenmiş şeker", unit: "g", group: "other", decimals: 0 },
  { key: "saturated_fat", name: "Doymuş yağ", unit: "g", group: "other", decimals: 0 },
];

/** Her açılışta çalışır: yalnızca eksik besinleri ekler, var olana dokunmaz. Kullanıcının satırını `startUser` yazar. */
export async function seedDatabase(db: NodePgDatabase): Promise<void> {
  await db
    .insert(nutrients)
    .values(SEED_NUTRIENTS.map((nutrient, index) => ({ ...nutrient, sort_order: (index + 1) * 10 })))
    .onConflictDoNothing();
}
