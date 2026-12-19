import type { Db } from "./client.ts";
import { nutrients, profile } from "./nutrition-schema.ts";

type SeedNutrient = Pick<typeof nutrients.$inferInsert, "key" | "name" | "unit" | "group">;

/** Sıra, listelerde görünme sırasıdır. */
export const SEED_NUTRIENTS: readonly SeedNutrient[] = [
  { key: "energy", name: "Kalori", unit: "kcal", group: "macro" },
  { key: "protein", name: "Protein", unit: "g", group: "macro" },
  { key: "carbs", name: "Karbonhidrat", unit: "g", group: "macro" },
  { key: "fat", name: "Yağ", unit: "g", group: "macro" },
  { key: "fiber", name: "Lif", unit: "g", group: "macro" },
  { key: "vitamin_c", name: "C vitamini", unit: "mg", group: "vitamin" },
  { key: "vitamin_a", name: "A vitamini", unit: "mcg RAE", group: "vitamin" },
  { key: "vitamin_d", name: "D vitamini", unit: "mcg", group: "vitamin" },
  { key: "vitamin_e", name: "E vitamini", unit: "mg", group: "vitamin" },
  { key: "vitamin_b12", name: "B12", unit: "mcg", group: "brain" },
  { key: "folate", name: "Folat", unit: "mcg", group: "vitamin" },
  { key: "calcium", name: "Kalsiyum", unit: "mg", group: "mineral" },
  { key: "iron", name: "Demir", unit: "mg", group: "mineral" },
  { key: "magnesium", name: "Magnezyum", unit: "mg", group: "mineral" },
  { key: "zinc", name: "Çinko", unit: "mg", group: "mineral" },
  { key: "potassium", name: "Potasyum", unit: "mg", group: "mineral" },
  { key: "sodium", name: "Sodyum", unit: "mg", group: "mineral" },
  { key: "omega3_epa_dha", name: "Omega-3 (EPA+DHA)", unit: "mg", group: "brain" },
  { key: "choline", name: "Kolin", unit: "mg", group: "brain" },
  { key: "vitamin_b6", name: "B6", unit: "mg", group: "brain" },
  { key: "water", name: "Su", unit: "ml", group: "other" },
  { key: "caffeine", name: "Kafein", unit: "mg", group: "other" },
  { key: "added_sugar", name: "Eklenmiş şeker", unit: "g", group: "other" },
  { key: "saturated_fat", name: "Doymuş yağ", unit: "g", group: "other" },
];

/** Her açılışta çalışır: yalnızca eksik satırları ekler, var olana dokunmaz. */
export function seedDatabase(db: Db) {
  db.transaction((tx) => {
    tx.insert(nutrients)
      .values(SEED_NUTRIENTS.map((nutrient, index) => ({ ...nutrient, sort_order: (index + 1) * 10 })))
      .onConflictDoNothing()
      .run();
    tx.insert(profile)
      .values({ id: 1, time_zone: "Europe/Istanbul", day_start: "04:00" })
      .onConflictDoNothing()
      .run();
  });
}
