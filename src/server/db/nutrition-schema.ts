/**
 * Beslenme verisinin tabloları. Alan adları veritabanında, serviste ve MCP/HTTP girdilerinde aynıdır
 * (snake_case); arada ad çeviren bir katman yoktur.
 */
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const NUTRIENT_GROUPS = ["macro", "vitamin", "mineral", "brain", "other"] as const;

/** Besin listesi veridir: yeni besin eklemek bu tabloya satır eklemektir. */
export const nutrients = sqliteTable("nutrients", {
  key: text().primaryKey(),
  name: text().notNull(),
  /** Besinin tek birimi. Bütün miktarlar ve hedefler bu birimdedir. */
  unit: text().notNull(),
  group: text({ enum: NUTRIENT_GROUPS }).notNull(),
  /**
   * Gösterilen değerin ondalık sayısı. Servisin döndürdüğü toplam, ortalama ve kayıt değerleri buna göre
   * yuvarlanır; saklanan değer ve ara hesaplar tam hassasiyettedir.
   */
  decimals: integer().notNull().default(1),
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

export const ACTORS = ["claude", "manual"] as const;
export const AUDITED_ENTITIES = ["entry", "food", "target", "profile"] as const;
export const AUDIT_ACTIONS = ["create", "update", "delete", "restore"] as const;

/** Her yazmanın geçmişi. Değerler yuvarlanmadan saklanır ki ileride geri alma birebir olsun. */
export const auditLog = sqliteTable(
  "audit_log",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    at: text().notNull(),
    actor: text({ enum: ACTORS }).notNull(),
    entity: text({ enum: AUDITED_ENTITIES }).notNull(),
    /** Hedefte besin anahtarı, profilde "1", ötekilerde satır numarası. */
    entity_id: text().notNull(),
    action: text({ enum: AUDIT_ACTIONS }).notNull(),
    before: text({ mode: "json" }).$type<Record<string, unknown>>(),
    after: text({ mode: "json" }).$type<Record<string, unknown>>(),
  },
  (table) => [index("audit_log_entity_idx").on(table.entity, table.entity_id)],
);

/** Tekrar güvenliği: bağlantı kopup aynı istek yeniden gelirse ikinci kez yazılmaz, ilk yanıt döner. */
export const clientRequests = sqliteTable("client_requests", {
  client_request_id: text().primaryKey(),
  operation: text().notNull(),
  /** Girdinin özeti; aynı kimliğin farklı içerikle kullanıldığını anlamak için. */
  input_hash: text().notNull(),
  response: text({ mode: "json" }).$type<unknown>().notNull(),
  created_at: text().notNull(),
});

/** min: ulaşılacak, max: aşılmayacak, around: yaklaşılacak değer. */
export const TARGET_TYPES = ["min", "max", "around"] as const;

/** Günlük hedefler, geçmişiyle: bir gün için geçerli olan, başlangıcı o günden büyük olmayan en yeni satırdır. */
export const targets = sqliteTable(
  "targets",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    /** Boşsa besin bu tarihten itibaren hedefsizdir. */
    amount: real(),
    type: text({ enum: TARGET_TYPES }).notNull(),
    valid_from: text().notNull(),
  },
  (table) => [
    uniqueIndex("targets_nutrient_date_idx").on(table.nutrient_key, table.valid_from),
    check("targets_amount_positive", sql`${table.amount} > 0`),
  ],
);

/** Değerin nereden geldiği. `database`: USDA ya da TürKomp gibi bir besin veritabanı. */
export const SOURCES = ["weighed", "label", "database", "photo_estimate", "general_estimate"] as const;

/** Kişisel yiyecek kütüphanesi. */
export const foods = sqliteTable(
  "foods",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    name: text().notNull(),
    brand: text(),
    aliases: text({ mode: "json" }).$type<string[]>().notNull(),
    /** Kabuğu ya da kemiği ayrılınca kalan pay. Boşsa bilinmiyor demektir, 1 demek değildir. */
    edible_ratio: real(),
    default_portion_g: real(),
    source: text({ enum: SOURCES }).notNull(),
    verified: integer({ mode: "boolean" }).notNull(),
  },
  (table) => [check("foods_edible_ratio_range", sql`${table.edible_ratio} > 0 and ${table.edible_ratio} <= 1`)],
);

/**
 * 100 g başına değerler. Değeri bilinmeyen besinin satırı yoktur; sıfır ise gerçekten sıfırdır.
 * Ayrı tablo olduğu için bilinmeyen besin anahtarını ve negatif değeri veritabanı da reddeder.
 */
export const foodNutrients = sqliteTable(
  "food_nutrients",
  {
    food_id: integer()
      .notNull()
      .references(() => foods.id),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    amount: real().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.food_id, table.nutrient_key] }),
    check("food_nutrients_not_negative", sql`${table.amount} >= 0`),
  ],
);

export const MEALS = ["breakfast", "lunch", "dinner", "snack", "supplement"] as const;
export const GRAMS_BASES = ["eaten", "with_shell"] as const;
export const CONFIDENCES = ["low", "medium", "high"] as const;

/** Yenenlerin kaydı. */
export const entries = sqliteTable(
  "entries",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    /** Kaydın ait olduğu gün. Yazılırken belirlenir; profil ayarı sonradan değişse de değişmez. */
    day: text().notNull(),
    /** Yenme zamanı, saat dilimi farkıyla. Yalnızca gün biliniyorsa boş. */
    eaten_at: text(),
    meal: text({ enum: MEALS }).notNull(),
    name: text().notNull(),
    food_id: integer().references(() => foods.id),
    /** Tartılan gram. */
    grams: real(),
    /** Neyin tartıldığı. */
    grams_basis: text({ enum: GRAMS_BASES }),
    /** Yenen gram: kütüphane kaydında besinler bunun üzerinden hesaplanır. */
    edible_grams: real(),
    /** Yiyeceğin kayıt anındaki yenebilir oranı. Kütüphane sonradan değişse de bu kalır. */
    edible_ratio: real(),
    quantity_text: text(),
    source: text({ enum: SOURCES }).notNull(),
    confidence: text({ enum: CONFIDENCES }).notNull(),
    note: text(),
    created_by: text({ enum: ACTORS }).notNull(),
    /** Yumuşak silme zamanı. Dolu olan kayıt özetlere girmez. */
    deleted_at: text(),
  },
  (table) => [
    index("entries_day_idx").on(table.day),
    check("entries_grams_positive", sql`${table.grams} > 0 and ${table.edible_grams} > 0`),
  ],
);

/**
 * Kaydın kendi besin değerleri; kütüphaneden gelse bile kayıt anındaki kopyadır.
 * Değeri bilinmeyen besinin satırı yoktur, böylece "kaç kayıtta veri var" satır sayısıdır.
 */
export const entryNutrients = sqliteTable(
  "entry_nutrients",
  {
    entry_id: integer()
      .notNull()
      .references(() => entries.id),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    amount: real().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entry_id, table.nutrient_key] }),
    check("entry_nutrients_not_negative", sql`${table.amount} >= 0`),
  ],
);
