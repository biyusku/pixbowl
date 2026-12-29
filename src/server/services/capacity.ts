import { count } from "drizzle-orm";
import { entries, foods, water } from "../db/nutrition-schema.ts";
import { mine, type UserTx } from "../db/user.ts";
import { problem, ServiceError } from "./errors.ts";

/**
 * Hesap başına en çok satır: tek bir hesap diski doldurmasın, dosyası indirilebilir kalsın. Günde 20 kayıtla ilkine
 * yedi yılda ulaşılır. Silinen kayıt, silinen su ve çıkarılan yiyecek de sayılır, çünkü yerinde durur.
 */
export const CAPACITY = { entries: 50_000, foods: 5_000, water: 50_000 };

const TABLES = { entries: { table: entries, name: "kayıt" }, foods: { table: foods, name: "yiyecek" }, water: { table: water, name: "su kaydı" } };

/** Yeni satırlara yer var mı. Yazmanın kilidi altında çağrılır: aynı anda gelen iki istek tavanı birlikte aşamaz. */
export async function requireRoom(user: UserTx, kind: keyof typeof CAPACITY, adding: number): Promise<void> {
  const { table, name } = TABLES[kind];
  const [row] = await user.tx.select({ rows: count() }).from(table).where(mine(table, user));
  if ((row?.rows ?? 0) + adding <= CAPACITY[kind]) return;
  const expected = `için yer kalmadı: hesap başına en çok ${CAPACITY[kind]} ${name} tutulabilir`;
  throw new ServiceError("conflict", [problem({ field: kind, received: adding, expected })]);
}
