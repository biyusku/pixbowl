/**
 * Beslenme verisinin tabloları. Alan adları veritabanında, serviste ve MCP/HTTP girdilerinde aynıdır
 * (snake_case); arada ad çeviren bir katman yoktur.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  pgTable,
  primaryKey,
  text,
  unique,
} from "drizzle-orm/pg-core";
import { oauthConsent, user } from "./auth-schema.ts";

/**
 * An: veritabanında `timestamptz`, uygulamada ve yanıtlarda `2026-12-19T12:00:00.000Z`. Metin olarak saklansaydı
 * geçersiz bir değer de yazılabilirdi; sürücünün kendi yazımı ise ("2026-12-19 12:00:00+00") yanıtları değiştirirdi.
 */
const instant = customType<{ data: string; driverData: string }>({
  dataType: () => "timestamp (3) with time zone",
  fromDriver: (value) => new Date(value).toISOString(),
});
/** Takvim günü, "2026-12-19". */
const day = () => date({ mode: "string" });
/** Satır numarası. İstekteki numara `integer` sınırını aşabilir; o zaman hata değil "böyle bir kayıt yok" dönmeli. */
const rowNumber = () => bigint({ mode: "number" });
/** Satırın sahibi. Hesap silinince satır da gider. */
const owner = () =>
  text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
/** Miktarlar. Postgres'in `real` türü 4 baytlıktır, 0,1 gibi değerleri bozardı. */
const amount = doublePrecision;

export const NUTRIENT_GROUPS = ["macro", "vitamin", "mineral", "brain", "other"] as const;

/** Herkesin ortak tablosu. Besin listesi veridir: yeni besin eklemek bu tabloya satır eklemektir. */
export const nutrients = pgTable("nutrients", {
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
  active: boolean().notNull().default(true),
});

export const SEXES = ["male", "female"] as const;
export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "active", "very_active"] as const;
export const GOALS = ["lose", "maintain", "gain"] as const;

/** İlk açılışın rızadan sonraki sayfaları, sırasıyla. */
export const FIRST_RUN_STEPS = ["targets", "connect", "done"] as const;

/**
 * Kullanıcı başına bir satır, hesapla birlikte açılır. Beden bilgileri doldurulana kadar boştur; saat ayarları hep doludur.
 * Kullanıcının yazmaları bu satırın kilidiyle sıraya girer.
 */
export const profile = pgTable("profile", {
  user_id: owner().primaryKey(),
  birth_year: integer(),
  sex: text({ enum: SEXES }),
  height_cm: amount(),
  weight_kg: amount(),
  activity_level: text({ enum: ACTIVITY_LEVELS }),
  goal: text({ enum: GOALS }),
  time_zone: text().notNull(),
  day_start: text().notNull(),
  /** İlk açılışta sıradaki sayfa. Beslenme bilgisi değildir: profil yanıtına, geçmişe ve indirilen dosyaya girmez. */
  first_run_step: text({ enum: FIRST_RUN_STEPS }).notNull().default("done"),
});

/**
 * Açık rıza ve yaş beyanı: hangi metinlerin hangi sürümüne, ne zaman. Metin değişince yeni satır gelir, eskisi durur.
 * Hesapla birlikte silinir.
 */
export const consents = pgTable(
  "consents",
  {
    user_id: owner(),
    consent_version: text().notNull(),
    notice_version: text().notNull(),
    given_at: instant().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.consent_version, table.notice_version] })],
);

/**
 * Bağlanan uygulamanın izni en son ne zaman kullanıldı. İznin satırına bağlıdır, izin silinince gider; satırı olmayan
 * izin daha hiç kullanılmamıştır.
 */
export const connections = pgTable(
  "connections",
  {
    consent_id: text()
      .primaryKey()
      .references(() => oauthConsent.id, { onDelete: "cascade" }),
    user_id: owner(),
    last_used_at: instant().notNull(),
  },
  (table) => [index("connections_user_idx").on(table.user_id)],
);

export const ACTORS = ["claude", "chatgpt", "manual"] as const;
export const AUDITED_ENTITIES = ["entry", "food", "target", "profile", "water"] as const;
export const AUDIT_ACTIONS = ["create", "update", "delete", "restore"] as const;

/**
 * Her yazmanın geçmişi. Değerler yuvarlanmadan saklanır ki ileride geri alma birebir olsun. `jsonb` alanların
 * sırasını değiştirirdi; tekrar edilen istek ilk yanıtı birebir alsın diye JSON sütunları `json`dur.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: rowNumber().primaryKey().generatedAlwaysAsIdentity(),
    user_id: owner(),
    at: instant().notNull(),
    actor: text({ enum: ACTORS }).notNull(),
    entity: text({ enum: AUDITED_ENTITIES }).notNull(),
    /** Hedefte besin anahtarı, profilde "1", ötekilerde satır numarası. */
    entity_id: text().notNull(),
    action: text({ enum: AUDIT_ACTIONS }).notNull(),
    before: json().$type<Record<string, unknown>>(),
    after: json().$type<Record<string, unknown>>(),
  },
  (table) => [index("audit_log_user_idx").on(table.user_id, table.id)],
);

/**
 * Tekrar güvenliği: bağlantı kopup aynı istek yeniden gelirse ikinci kez yazılmaz, ilk yanıt döner. Kimliği istemci üretir,
 * iki kullanıcınınki aynı olabilir; o yüzden kimlik yalnızca sahibiyle birlikte tektir.
 */
export const clientRequests = pgTable(
  "client_requests",
  {
    user_id: owner(),
    client_request_id: text().notNull(),
    operation: text().notNull(),
    /** Girdinin özeti; aynı kimliğin farklı içerikle kullanıldığını anlamak için. */
    input_hash: text().notNull(),
    response: json().$type<unknown>().notNull(),
    created_at: instant().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.client_request_id] })],
);

/** min: ulaşılacak, max: aşılmayacak, around: yaklaşılacak değer. */
export const TARGET_TYPES = ["min", "max", "around"] as const;

/** Günlük hedefler, geçmişiyle: bir gün için geçerli olan, başlangıcı o günden büyük olmayan en yeni satırdır. */
export const targets = pgTable(
  "targets",
  {
    id: rowNumber().primaryKey().generatedAlwaysAsIdentity(),
    user_id: owner(),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    /** Boşsa besin bu tarihten itibaren hedefsizdir. */
    amount: amount(),
    type: text({ enum: TARGET_TYPES }).notNull(),
    valid_from: day().notNull(),
  },
  (table) => [
    unique("targets_user_nutrient_date").on(table.user_id, table.nutrient_key, table.valid_from),
    check("targets_amount_positive", sql`${table.amount} > 0`),
  ],
);

/** Değerin nereden geldiği. `database`: USDA ya da TürKomp gibi bir besin veritabanı. */
export const SOURCES = ["weighed", "label", "database", "photo_estimate", "general_estimate"] as const;

/** Kişisel yiyecek kütüphanesi. */
export const foods = pgTable(
  "foods",
  {
    id: rowNumber().primaryKey().generatedAlwaysAsIdentity(),
    user_id: owner(),
    name: text().notNull(),
    brand: text(),
    aliases: json().$type<string[]>().notNull(),
    /** Kabuğu ya da kemiği ayrılınca kalan pay. Boşsa bilinmiyor demektir, 1 demek değildir. */
    edible_ratio: amount(),
    default_portion_g: amount(),
    source: text({ enum: SOURCES }).notNull(),
    verified: boolean().notNull(),
    /** Kütüphaneden çıkarıldığı an. Satır silinmez: ondan yapılmış kayıtlar ona bağlı kalır. */
    deleted_at: instant(),
  },
  (table) => [
    // Kaydın yiyeceğe sahibiyle birlikte bağlanabilmesi için.
    unique("foods_user_id_id").on(table.user_id, table.id),
    check("foods_edible_ratio_range", sql`${table.edible_ratio} > 0 and ${table.edible_ratio} <= 1`),
  ],
);

/**
 * 100 g başına değerler; sahibi yiyeceğin sahibidir. Değeri bilinmeyen besinin satırı yoktur; sıfır ise gerçekten sıfırdır.
 * Ayrı tablo olduğu için bilinmeyen besin anahtarını ve negatif değeri veritabanı da reddeder.
 */
export const foodNutrients = pgTable(
  "food_nutrients",
  {
    food_id: rowNumber()
      .notNull()
      .references(() => foods.id, { onDelete: "cascade" }),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    amount: amount().notNull(),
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
export const entries = pgTable(
  "entries",
  {
    id: rowNumber().primaryKey().generatedAlwaysAsIdentity(),
    user_id: owner(),
    /** Kaydın ait olduğu gün. Yazılırken belirlenir; profil ayarı sonradan değişse de değişmez. */
    day: day().notNull(),
    /** Yenme zamanı, girildiği saat dilimi farkıyla. Metindir: `timestamptz` farkı atardı. Yalnızca gün biliniyorsa boş. */
    eaten_at: text(),
    meal: text({ enum: MEALS }).notNull(),
    name: text().notNull(),
    food_id: rowNumber(),
    /** Tartılan gram. */
    grams: amount(),
    /** Neyin tartıldığı. */
    grams_basis: text({ enum: GRAMS_BASES }),
    /** Yenen gram: kütüphane kaydında besinler bunun üzerinden hesaplanır. */
    edible_grams: amount(),
    /** Yiyeceğin kayıt anındaki yenebilir oranı. Kütüphane sonradan değişse de bu kalır. */
    edible_ratio: amount(),
    quantity_text: text(),
    source: text({ enum: SOURCES }).notNull(),
    confidence: text({ enum: CONFIDENCES }).notNull(),
    note: text(),
    created_by: text({ enum: ACTORS }).notNull(),
    /** Yumuşak silme zamanı. Dolu olan kayıt özetlere girmez. */
    deleted_at: instant(),
  },
  (table) => [
    index("entries_user_day_idx").on(table.user_id, table.day),
    // Hesap silinirken her yiyecek için "bağlı kayıt kaldı mı" diye bakılır. Dizinsiz, dolu hesap süre sınırına takılırdı.
    index("entries_user_food_idx").on(table.user_id, table.food_id).where(sql`${table.food_id} is not null`),
    // Başkasının yiyeceğine bağlı kaydı veritabanı da reddeder.
    foreignKey({ name: "entries_own_food", columns: [table.user_id, table.food_id], foreignColumns: [foods.user_id, foods.id] }),
    check("entries_grams_positive", sql`${table.grams} > 0 and ${table.edible_grams} > 0`),
  ],
);

/**
 * Kaydın kendi besin değerleri, sahibi kaydın sahibidir; kütüphaneden gelse bile kayıt anındaki kopyadır.
 * Değeri bilinmeyen besinin satırı yoktur, böylece "kaç kayıtta veri var" satır sayısıdır.
 */
export const entryNutrients = pgTable(
  "entry_nutrients",
  {
    entry_id: rowNumber()
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    nutrient_key: text()
      .notNull()
      .references(() => nutrients.key),
    amount: amount().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.entry_id, table.nutrient_key] }),
    check("entry_nutrients_not_negative", sql`${table.amount} >= 0`),
  ],
);

/** Bir seferde içilen suyun sınırı: fazlası yazım yanlışıdır. */
export const MAX_DRINK_ML = 5_000;

/**
 * İçilen su. Yemek kaydı değildir: serbest kayıt olsaydı günde sekiz satır listeyi doldurur, öteki besinleri eksik gösterir ve
 * yalnızca su içilen günü kayıtlı gün sayıp haftanın ortalamasını düşürürdü. Düzeltmesi yoktur, silinip doğrusu eklenir.
 */
export const water = pgTable(
  "water",
  {
    id: rowNumber().primaryKey().generatedAlwaysAsIdentity(),
    user_id: owner(),
    /** `entries.day` gibi: yazılırken belirlenir. */
    day: day().notNull(),
    /** `entries.eaten_at` gibi: yalnızca gün biliniyorsa boş. */
    drunk_at: text(),
    amount_ml: integer().notNull(),
    created_by: text({ enum: ACTORS }).notNull(),
    deleted_at: instant(),
  },
  (table) => [
    index("water_user_day_idx").on(table.user_id, table.day),
    // Karttaki düğmenin miktarı: siteden en son eklenen. Her Bugün açılışında aranır.
    index("water_user_last_idx").on(table.user_id, table.id).where(sql`${table.created_by} = 'manual' and ${table.deleted_at} is null`),
    check("water_amount_range", sql`${table.amount_ml} between 1 and ${sql.raw(String(MAX_DRINK_ML))}`),
  ],
);
