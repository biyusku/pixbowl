import type { UserTx } from "../db/user.ts";
import { positionPrefix, type Warning } from "./errors.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { roundAmount } from "./round.ts";
import { readTargets, type TargetsOn } from "./targets.ts";
import { withoutWater } from "./water-nutrient.ts";

/**
 * Tek kayıtta ya da 100 gramda günlük hedefin bu kadar katı olağan dışıdır. mg yerine mcg sanılmış bir
 * değer 1000 kat büyük çıkar ve gerçek miktar hedefin yüzde birini geçiyorsa yakalanır. Karaciğerdeki
 * B12 ya da yüksek dozlu takviye gibi gerçek değerler de aşabilir, o yüzden ret değil uyarıdır.
 */
const TARGET_MULTIPLE = 10;
/** Kaydın gramı bilinmiyorsa bir besinin tek başına ulaşamayacağı ağırlık. */
const HEAVIEST_G = 1000;

const GRAMS_PER_UNIT: Record<string, number> = { g: 1, mg: 1e-3, mcg: 1e-6 };
/** En yoğun enerji kaynağı yağdır, gramı 9 kcal. Hiçbir yiyecek bundan fazlasını taşıyamaz. */
const MAX_KCAL_PER_G = 9;

/** Miktarların karşılaştırıldığı ölçüler. Bir kez okunur; toplu yazmada her kayıt için yeniden sorgulanmaz. */
export type Measures = { nutrients: Nutrient[]; targetsOn: TargetsOn };

export const readMeasures = async (user: UserTx): Promise<Measures> => ({
  nutrients: withoutWater(await listNutrients(user.tx)),
  targetsOn: await readTargets(user),
});

/**
 * Birimi karıştırılmış gibi duran miktarlar için tek bir uyarı; yoksa boş liste. Eşikler besine göre
 * koda yazılmaz: hedef ve birim veridir, sonradan eklenen besinde de çalışır.
 */
export function unusualAmounts(
  { nutrients, targetsOn }: Measures,
  values: Record<string, number>,
  at: { day: string; grams: number | null; position?: number | null; field: string },
): Warning[] {
  const { day, grams, position = null, field } = at;
  const targets = targetsOn(day);
  const heaviest = grams === null ? HEAVIEST_G : roundAmount(grams);
  const received: Record<string, number> = {};
  const details: string[] = [];
  for (const { key, unit } of nutrients) {
    const amount = roundAmount(values[key] ?? 0);
    const weight = amount * (GRAMS_PER_UNIT[unit.split(" ")[0] ?? ""] ?? 0);
    const target = targets.get(key)?.amount;
    const maxKcal = roundAmount(heaviest * MAX_KCAL_PER_G);
    let reason: string | null = null;
    if (unit === "kcal" && grams !== null && amount > maxKcal) {
      reason = `${heaviest} g yiyecekte en çok ${maxKcal} kcal olabilir`;
    } else if (weight > heaviest) {
      reason = grams === null ? `${HEAVIEST_G} gramdan ağır` : `${heaviest} g yiyecekten ağır`;
    } else if (target !== undefined && amount > target * TARGET_MULTIPLE) {
      reason = `günlük hedef ${target} ${unit}`;
    }
    if (reason === null) continue;
    received[key] = amount;
    details.push(`${key} ${amount} ${unit} (${reason})`);
  }
  if (details.length === 0) return [];
  const message = `${positionPrefix(position)}olağan dışı miktar, birimi denetlenmeli: ${details.join(", ")}`;
  return [{ code: "unusual_amount", position, field, received, message }];
}
