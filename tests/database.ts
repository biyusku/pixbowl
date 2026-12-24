import { hashPassword } from "better-auth/crypto";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { afterAll, onTestFinished } from "vitest";
import { account, user } from "../src/server/db/auth-schema.ts";
import { type Db, openPool, writeTransaction } from "../src/server/db/client.ts";
import * as nutrition from "../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../src/server/db/seed.ts";
import type { UserDb } from "../src/server/db/user.ts";
import { startUser } from "../src/server/services/new-user.ts";
import { createDatabase, databaseUrl, onServer, TEMPLATE } from "./postgres.ts";
import { settle } from "./settled.ts";

type TestDatabase = { url: string; db: Db; max: number };

/**
 * Bir işlemin içinden yanlışlıkla `tx` yerine `db` kullanan sorgu, tek bağlantılı havuzda bağlantı bekler ve testi
 * düşürür. Çok bağlantılı havuzda hiç belli olmazdı. Aynı anda gelen istekleri deneyen test `max` verir.
 */
const ONE_CONNECTION = 1;

const free: TestDatabase[] = [];
const ofThisFile: TestDatabase[] = [];
let opened = 0;

/**
 * Yalnızca bu teste ait, göçleri ve tohumu çalışmış boş veritabanı.
 *
 * İlk kez istenen veritabanı şablondan kopyalanır, sonraki testlerde boşaltılıp yeniden kullanılır: kopyalayıp silmek
 * testte yarım saniye tutuyordu, boşaltmak birkaç ms. Şemayı değiştiren test, değişikliğini kendisi geri alır.
 */
export async function openTestDatabase({ max = ONE_CONNECTION } = {}): Promise<Db> {
  const index = free.findIndex((item) => item.max === max && !item.db.$client.ending);
  const database = index >= 0 ? (free.splice(index, 1)[0] as TestDatabase) : await openNext(max);
  await clear(database.db);
  const giveBack = () => void free.push(database);
  try {
    onTestFinished(giveBack);
  } catch {
    // `beforeAll` içinde açıldı: dosya bitene kadar kullanılır.
  }
  return database.db;
}

/** Kullanıcıyı, yoksa, uygulamanın kendi başlangıç adımıyla açar. `settled: false`: ilk açılışa hiç başlamamış kişi. */
export async function addUser(db: Db, userId: string, { settled = true } = {}): Promise<UserDb> {
  await writeTransaction(db, async (tx) => {
    const row = { id: userId, name: `Ad ${userId}`, email: `${userId}@ornek.test` };
    const created = await tx.insert(user).values(row).onConflictDoNothing().returning({ id: user.id });
    if (created.length > 0) await startUser(tx, userId);
  });
  if (settled) await settle({ db, userId });
  return { db, userId };
}

export const PASSWORD = "ıhlamur çayı 7";

/** Kullanıcıya e-postasıyla girebileceği bir parola verir. */
export async function givePassword({ db, userId }: UserDb, password = PASSWORD) {
  const row = { id: `parola-${userId}`, accountId: userId, providerId: "credential", userId, updatedAt: new Date() };
  await db.insert(account).values({ ...row, password: await hashPassword(password.normalize("NFC")) });
}

/** Testlerin kendi kullanıcısı. */
export const ME = "ben";

/** Boş veritabanı ve içinde yeni açılmış tek kullanıcı. */
export const openTestUser = async (options?: { max?: number }): Promise<UserDb> => addUser(await openTestDatabase(options), ME);

/** Veritabanının adı dosyalar arasında yeniden kullanılır; aynı anda koşan işçilerinki ayrıdır. */
async function openNext(max: number): Promise<TestDatabase> {
  const name = `follow_test_${process.env.VITEST_POOL_ID}_${++opened}`;
  const exists = await onServer((client) => client.query("select 1 from pg_database where datname = $1", [name]));
  if (exists.rowCount === 0) {
    await createDatabase(name, TEMPLATE);
    // Her yazmada diskin beklenmesi testte bir şey göstermez.
    await onServer((client) => client.query(`alter database ${name} set synchronous_commit = off`));
  }
  const url = databaseUrl(name);
  const database = { url, db: openPool(url, { max }), max };
  ofThisFile.push(database);
  return database;
}

/** Bütün satırları siler, numaraları başa alır. `truncate` da aynısını yapar ama her tablo için diske dosya yazar. */
async function clear(db: Db) {
  const { rows } = await db.$client.query<{ name: string }>(
    "select quote_ident(tablename) as name from pg_tables where schemaname = 'public'",
  );
  await db.$client.query(`
    begin;
    set local session_replication_role = replica;
    ${rows.map(({ name }) => `delete from ${name};`).join(" ")}
    select setval(oid, 1, false) from pg_class where relkind = 'S' and relnamespace = 'public'::regnamespace;
    commit;
  `);
  await seedDatabase(db);
}

/** Beslenme şemasındaki bütün tablolar; yeni eklenen kendiliğinden girer. */
export const TABLES = Object.values(nutrition).flatMap((value: unknown) => (is(value, PgTable) ? [getTableConfig(value)] : []));

/** Beslenme tablolarının bütün satırları, sütunlarının ham haliyle. */
export async function contentsOf(db: Db): Promise<Record<string, string[]>> {
  const contents: Record<string, string[]> = {};
  for (const { name } of TABLES) {
    const { rows } = await db.$client.query<{ row: string }>(`select t::text as row from ${name} t order by 1`);
    contents[name] = rows.map(({ row }) => row);
  }
  return contents;
}

afterAll(async () => {
  for (const { db } of ofThisFile) if (!db.$client.ending) await db.$client.end();
});
