import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { nutrients, profile, type TARGET_TYPES, targets } from "./nutrition-schema.ts";

type SeedNutrient = Pick<typeof nutrients.$inferInsert, "key" | "name" | "unit" | "group" | "decimals"> & {
  target?: { amount: number; type: (typeof TARGET_TYPES)[number] };
};

/**
 * Sıra, listelerde görünme sırasıdır.
 *
 * Ondalık sayısı: bir basamağın günlük hedefin (hedefsizse olağan günlük alımın) en çok %5'i olacağı
 * kadar. 400 mg magnezyumda 1 mg yeter, 1,3 mg B6'da 0,01 mg gerekir. Tahmine dayalı bir günlükte
 * fazlası olmayan bir kesinlik gösterir.
 *
 * Hedefler 19-30 yaş erkek içindir ve 2026-12-19'da kaynağından okundu. Aksi yazmıyorsa kaynak,
 * ABD Ulusal Akademileri'nin DRI tablolarıdır (RDA ya da AI), Health Canada'nın yayımladığı haliyle:
 * https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables.html
 * Kalori ve makrolar profilden önerilir; su, eklenmiş şeker ve doymuş yağ için karar kullanıcınındır.
 */
export const SEED_NUTRIENTS: readonly SeedNutrient[] = [
  { key: "energy", name: "Kalori", unit: "kcal", group: "macro", decimals: 0 },
  { key: "protein", name: "Protein", unit: "g", group: "macro", decimals: 0 },
  { key: "carbs", name: "Karbonhidrat", unit: "g", group: "macro", decimals: 0 },
  { key: "fat", name: "Yağ", unit: "g", group: "macro", decimals: 0 },
  { key: "fiber", name: "Lif", unit: "g", group: "macro", decimals: 0, target: { amount: 38, type: "min" } },
  { key: "vitamin_c", name: "C vitamini", unit: "mg", group: "vitamin", decimals: 0, target: { amount: 90, type: "min" } },
  { key: "vitamin_a", name: "A vitamini", unit: "mcg RAE", group: "vitamin", decimals: 0, target: { amount: 900, type: "min" } },
  { key: "vitamin_d", name: "D vitamini", unit: "mcg", group: "vitamin", decimals: 1, target: { amount: 15, type: "min" } },
  // DRI değeri alfa-tokoferol içindir.
  { key: "vitamin_e", name: "E vitamini", unit: "mg", group: "vitamin", decimals: 1, target: { amount: 15, type: "min" } },
  { key: "vitamin_b12", name: "B12", unit: "mcg", group: "brain", decimals: 1, target: { amount: 2.4, type: "min" } },
  // DRI değeri mcg DFE (besinsel folat eşdeğeri) cinsindendir.
  { key: "folate", name: "Folat", unit: "mcg", group: "vitamin", decimals: 0, target: { amount: 400, type: "min" } },
  { key: "calcium", name: "Kalsiyum", unit: "mg", group: "mineral", decimals: 0, target: { amount: 1000, type: "min" } },
  { key: "iron", name: "Demir", unit: "mg", group: "mineral", decimals: 1, target: { amount: 8, type: "min" } },
  { key: "magnesium", name: "Magnezyum", unit: "mg", group: "mineral", decimals: 0, target: { amount: 400, type: "min" } },
  { key: "zinc", name: "Çinko", unit: "mg", group: "mineral", decimals: 1, target: { amount: 11, type: "min" } },
  { key: "potassium", name: "Potasyum", unit: "mg", group: "mineral", decimals: 0, target: { amount: 3400, type: "min" } },
  // DRI tablosundaki CDRR: bunun üstünün azaltılması önerilir.
  { key: "sodium", name: "Sodyum", unit: "mg", group: "mineral", decimals: 0, target: { amount: 2300, type: "max" } },
  // EFSA, yetişkin için yeterli alım (AI): https://pmc.ncbi.nlm.nih.gov/articles/PMC8114199
  { key: "omega3_epa_dha", name: "Omega-3 (EPA+DHA)", unit: "mg", group: "brain", decimals: 0, target: { amount: 250, type: "min" } },
  { key: "choline", name: "Kolin", unit: "mg", group: "brain", decimals: 0, target: { amount: 550, type: "min" } },
  { key: "vitamin_b6", name: "B6", unit: "mg", group: "brain", decimals: 2, target: { amount: 1.3, type: "min" } },
  { key: "water", name: "Su", unit: "ml", group: "other", decimals: 0 },
  // EFSA, sağlıklı yetişkinde güvenlik kaygısı doğurmayan günlük alım: https://www.efsa.europa.eu/en/topics/topic/caffeine
  { key: "caffeine", name: "Kafein", unit: "mg", group: "other", decimals: 0, target: { amount: 400, type: "max" } },
  { key: "added_sugar", name: "Eklenmiş şeker", unit: "g", group: "other", decimals: 0 },
  { key: "saturated_fat", name: "Doymuş yağ", unit: "g", group: "other", decimals: 0 },
];

/** Başlangıç hedefleri geçmişe girilen kayıtlarda da geçerli olsun diye eski bir tarihle başlar. */
export const SEED_TARGET_DATE = "2000-01-01";

/** Her açılışta çalışır: yalnızca eksik satırları ekler, var olana dokunmaz. */
export async function seedDatabase(db: NodePgDatabase): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(nutrients)
      .values(SEED_NUTRIENTS.map(({ target: _target, ...nutrient }, index) => ({ ...nutrient, sort_order: (index + 1) * 10 })))
      .onConflictDoNothing();
    await tx
      .insert(targets)
      .values(
        SEED_NUTRIENTS.flatMap(({ key, target }) =>
          target ? [{ nutrient_key: key, valid_from: SEED_TARGET_DATE, ...target }] : [],
        ),
      )
      .onConflictDoNothing();
    await tx.insert(profile).values({ id: 1, time_zone: "Europe/Istanbul", day_start: "04:00" }).onConflictDoNothing();
  });
}
