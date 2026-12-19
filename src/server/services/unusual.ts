import type { Reader } from "../db/client.ts";
import type { Warning } from "./errors.ts";
import { listNutrients } from "./nutrients.ts";
import { roundAmount } from "./round.ts";
import { targetsOn } from "./targets.ts";

/**
 * Tek kayıtta ya da 100 gramda günlük hedefin bu kadar katı olağan dışıdır. mg yerine mcg sanılmış bir
 * değer 1000 kat büyük çıkar ve gerçek miktar hedefin yüzde birini geçiyorsa yakalanır. Karaciğerdeki
 * B12 ya da yüksek dozlu takviye gibi gerçek değerler de aşabilir, o yüzden ret değil uyarıdır.
 */
const TARGET_MULTIPLE = 10;
/** Kaydın gramı bilinmiyorsa bir besinin tek başına ulaşamayacağı ağırlık. */
const HEAVIEST_G = 1000;

const GRAMS_PER_UNIT: Record<string, number> = { g: 1, mg: 1e-3, mcg: 1e-6 };

/**
 * Birimi karıştırılmış gibi duran miktarlar için tek bir uyarı; yoksa boş liste. Eşikler besine göre
 * koda yazılmaz: hedef ve birim veridir, sonradan eklenen besinde de çalışır.
 */
export function unusualAmounts(
  db: Reader,
  values: Record<string, number>,
  at: { day: string; grams: number | null; position?: number | null; field: string },
): Warning[] {
  const { day, grams, position = null, field } = at;
  const targets = targetsOn(db, day);
  const heaviest = grams === null ? HEAVIEST_G : roundAmount(grams);
  const received: Record<string, number> = {};
  const details: string[] = [];
  for (const { key, unit } of listNutrients(db)) {
    const amount = roundAmount(values[key] ?? 0);
    const weight = amount * (GRAMS_PER_UNIT[unit.split(" ")[0] ?? ""] ?? 0);
    const target = targets.get(key)?.amount;
    const reason =
      weight > heaviest
        ? grams === null
          ? `${HEAVIEST_G} gramdan ağır`
          : `${heaviest} g yiyecekten ağır`
        : target !== undefined && amount > target * TARGET_MULTIPLE
          ? `günlük hedef ${target} ${unit}`
          : null;
    if (reason === null) continue;
    received[key] = amount;
    details.push(`${key} ${amount} ${unit} (${reason})`);
  }
  if (details.length === 0) return [];
  const prefix = position === null ? "" : `${position}. kayıt: `;
  const message = `${prefix}olağan dışı miktar, birimi denetlenmeli: ${details.join(", ")}`;
  return [{ code: "unusual_amount", position, field, received, message }];
}
