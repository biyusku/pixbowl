import { sql } from "drizzle-orm";
import { entries, foods } from "../db/nutrition-schema.ts";
import { mine, type UserTx } from "../db/user.ts";

/**
 * Var olan satırları tek sorguyla değiştirir: her sorgu ağdan geçer, satır başına biri çok sürerdi.
 *
 * @param columns Değiştirilecek sütunlar, Postgres türleriyle. Her satır hepsinin yeni değerini taşır.
 */
export async function overwriteRows(user: UserTx, table: typeof entries | typeof foods, columns: Record<string, string>, rows: { id: number }[]) {
  // Yarım kalmış bir emoji JSON'da geçersiz kaçış olur ve bütün yazmayı düşürürdü; düz metin sütununda "\uFFFD" olarak saklanır.
  const json = JSON.stringify(rows, (_key, value: unknown) => (typeof value === "string" ? Buffer.from(value).toString() : value));
  const types = sql.raw(Object.entries(columns).map(([name, type]) => `${name} ${type}`).join(", "));
  const values = Object.fromEntries(Object.keys(columns).map((name) => [name, sql.raw(`edited.${name}`)]));
  await user.tx
    .update(table)
    .set(values)
    .from(sql`jsonb_to_recordset(${json}::jsonb) as edited(id bigint, ${types})`)
    .where(mine(table, user, sql`${table.id} = edited.id`));
}
