/**
 * Beslenme verisinin tabloları. Alan adları veritabanında, serviste ve MCP/HTTP girdilerinde aynıdır
 * (snake_case); arada ad çeviren bir katman yoktur.
 */
import { sql } from "drizzle-orm";
import { check, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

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

export const SEXES = ["male", "female"] as const;
export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "active", "very_active"] as const;
export const GOALS = ["lose", "maintain", "gain"] as const;

/** Tek satırlık tablo. Beden bilgileri doldurulana kadar boştur; saat ayarları hep doludur. */
export const profile = sqliteTable(
  "profile",
  {
    id: integer().primaryKey(),
    birth_year: integer(),
    sex: text({ enum: SEXES }),
    height_cm: real(),
    weight_kg: real(),
    activity_level: text({ enum: ACTIVITY_LEVELS }),
    goal: text({ enum: GOALS }),
    time_zone: text().notNull(),
    day_start: text().notNull(),
  },
  (table) => [check("profile_single_row", sql`${table.id} = 1`)],
);
