import type { SEXES, TARGET_TYPES } from "../db/nutrition-schema.ts";

type Sex = (typeof SEXES)[number];
export type ReferenceValue = { nutrient_key: string; amount: number; type: (typeof TARGET_TYPES)[number] };

/** İlk üç yaş grubunun son yaşı; dördüncüsü 71 ve üstüdür. */
const LAST_AGES = [30, 50, 70] as const;
/** 19–30, 31–50, 51–70, 71 ve üstü. */
type ByAge = readonly [number, number, number, number];
type Row = { nutrient_key: string; type: ReferenceValue["type"] } & (Record<Sex, ByAge> | { everyone: number });

/**
 * Sağlıklı yetişkinin resmî günlük değerleri; hamilelik ve emzirme için değildir. Kalori ve makrolar profilden
 * hesaplanır (suggestion.ts); su, eklenmiş şeker ve doymuş yağ için karar kullanıcınındır.
 *
 * Aksi yazmıyorsa kaynak, ABD Ulusal Akademileri'nin DRI tablolarıdır (RDA ya da AI), Health Canada'nın yayımladığı
 * haliyle; her hücre 2026-12-24'te tablodan okundu:
 * https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables.html
 */
const ROWS: readonly Row[] = [
  { nutrient_key: "fiber", type: "min", male: [38, 38, 30, 30], female: [25, 25, 21, 21] },
  { nutrient_key: "vitamin_c", type: "min", male: [90, 90, 90, 90], female: [75, 75, 75, 75] },
  { nutrient_key: "vitamin_a", type: "min", male: [900, 900, 900, 900], female: [700, 700, 700, 700] },
  { nutrient_key: "vitamin_d", type: "min", male: [15, 15, 15, 20], female: [15, 15, 15, 20] },
  // DRI değeri alfa-tokoferol içindir.
  { nutrient_key: "vitamin_e", type: "min", everyone: 15 },
  { nutrient_key: "vitamin_b12", type: "min", everyone: 2.4 },
  // DRI değeri mcg DFE (besinsel folat eşdeğeri) cinsindendir.
  { nutrient_key: "folate", type: "min", everyone: 400 },
  { nutrient_key: "calcium", type: "min", male: [1000, 1000, 1000, 1200], female: [1000, 1000, 1200, 1200] },
  { nutrient_key: "iron", type: "min", male: [8, 8, 8, 8], female: [18, 18, 8, 8] },
  { nutrient_key: "magnesium", type: "min", male: [400, 420, 420, 420], female: [310, 320, 320, 320] },
  { nutrient_key: "zinc", type: "min", male: [11, 11, 11, 11], female: [8, 8, 8, 8] },
  { nutrient_key: "potassium", type: "min", male: [3400, 3400, 3400, 3400], female: [2600, 2600, 2600, 2600] },
  // DRI tablosundaki CDRR: bunun üstünün azaltılması önerilir.
  { nutrient_key: "sodium", type: "max", everyone: 2300 },
  // EFSA, yetişkin için yeterli alım (AI): https://pmc.ncbi.nlm.nih.gov/articles/PMC8114199
  { nutrient_key: "omega3_epa_dha", type: "min", everyone: 250 },
  { nutrient_key: "choline", type: "min", male: [550, 550, 550, 550], female: [425, 425, 425, 425] },
  { nutrient_key: "vitamin_b6", type: "min", male: [1.3, 1.3, 1.7, 1.7], female: [1.3, 1.3, 1.5, 1.5] },
  // EFSA, sağlıklı yetişkinde güvenlik kaygısı doğurmayan günlük alım: https://www.efsa.europa.eu/en/topics/topic/caffeine
  { nutrient_key: "caffeine", type: "max", everyone: 400 },
];

/**
 * Yaşın ve cinsiyetin 17 değeri, besinlerin listelerdeki sırasıyla. Tabloda 18 yaş 14–18 grubundadır; burada 19–30'un
 * değerlerini alır: profilde yalnızca doğum yılı vardır, o yıl içinde 19 olacak kişiyle 18'inde kalan ayırt edilemez.
 */
export function referenceValues(sex: Sex, age: number): ReferenceValue[] {
  const found = LAST_AGES.findIndex((last) => age <= last);
  const group = found === -1 ? LAST_AGES.length : found;
  return ROWS.map((row) => ({ nutrient_key: row.nutrient_key, amount: "everyone" in row ? row.everyone : (row[sex][group] as number), type: row.type }));
}
