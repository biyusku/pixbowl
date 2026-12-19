/**
 * Beslenme verisinin tabloları. Alan adları veritabanında, serviste ve MCP/HTTP girdilerinde aynıdır
 * (snake_case); arada ad çeviren bir katman yoktur.
 */
import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const NUTRIENT_GROUPS = ["macro", "vitamin", "mineral", "brain", "other"] as const;

/** Besin listesi veridir: yeni besin eklemek bu tabloya satır eklemektir. */
export const nutrients = sqliteTable("nutrients", {
  key: text().primaryKey(),
  name: text().notNull(),
  /** Besinin tek birimi. Bütün miktarlar ve hedefler bu birimdedir. */
  unit: text().notNull(),
  group: text({ enum: NUTRIENT_GROUPS }).notNull(),
  sort_order: integer().notNull().default(1000),
  active: integer({ mode: "boolean" }).notNull().default(sql`1`),
});
