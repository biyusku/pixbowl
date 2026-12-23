import { fileURLToPath } from "node:url";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { PgTransaction, type PgTransactionConfig } from "drizzle-orm/pg-core";
import { Client, Pool } from "pg";
import { seedDatabase } from "./seed.ts";

// src/server/db ve dist/server/db köke aynı uzaklıkta olduğu için ikisinde de doğru çıkar.
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../drizzle", import.meta.url));

export type Db = NodePgDatabase & { $client: Pool };
/** Süren bir işlem: bütün sorguları aynı bağlantıdan gider ve birbirinin yazdığını görür. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Okuma fonksiyonları hem havuzu hem de süren bir işlemi kabul eder. */
export type Reader = Db | Tx;

/**
 * Bağlantı havuzu. Bağlantılar ilk sorguda kurulur, kopan bağlantının yerine sıradaki sorgu yenisini açar.
 *
 * Süreler Claude'un beklediği 10 saniyeye göredir: veritabanı yanıt vermiyorsa istek askıda kalmaz, hata döner.
 */
export function openPool(url: string, { max = 10 } = {}): Db {
  const pool = new Pool({
    connectionString: url,
    max,
    application_name: "follow",
    // Better Auth zamanları dilimsiz saklar; varsayılan `now()` sunucunun yerel ayarına göre kaymasın.
    options: "-c timezone=UTC",
    keepAlive: true,
    // Dolu havuzda sıra beklemek de bu süreye girer.
    connectionTimeoutMillis: 5_000,
    // Kilit beklemek de bu süreye girer.
    statement_timeout: 8_000,
    // Ağ sessizce kesilirse sunucunun süresi buraya ulaşmaz, istemci de sayar.
    query_timeout: 9_000,
    idle_in_transaction_session_timeout: 15_000,
  });
  // Boştaki bağlantı kopunca havuz bunu yayar; dinleyen olmazsa süreç kapanır.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(JSON.stringify({ event: "database_connection_lost", code: error.code }));
  });
  return drizzle({ client: pool });
}

/** Rastgele seçilmiş bir sayı; açılan her süreç aynı kilidi ister. */
const STARTUP_LOCK = 7_301_946_112;

/**
 * Göçleri ve tohumu çalıştırır. Yayında eski ve yeni süreç bir süre birlikte ayaktadır: aynı anda açılan iki süreçten
 * ikincisi birincinin bitmesini bekler ve yapacak iş bulmaz. Süreç yarıda ölürse kilit bağlantıyla birlikte kalkar.
 */
export async function prepareDatabase(url: string): Promise<void> {
  const client = new Client({ connectionString: url, application_name: "follow-startup", connectionTimeoutMillis: 10_000 });
  // Kopan bağlantının hatası süren sorgudan da gelir; dinleyen olmazsa süreç ondan önce kapanır.
  client.on("error", () => {});
  await client.connect();
  try {
    const db = drizzle({ client });
    await db.execute(sql`select pg_advisory_lock(${STARTUP_LOCK})`);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    await seedDatabase(db);
  } finally {
    await client.end();
  }
}

/**
 * Drizzle'ın havuz üstündeki `transaction`'ı kopan bağlantıya dayanmaz: `begin` hata verirse bağlantıyı havuza geri vermez
 * (birkaç kopmadan sonra havuz tükenir), işlem sürerken kopan bağlantının hatasını da dinlemez (süreç kapanır). Burada
 * bağlantı her durumda geri verilir, veritabanı hatasından sonra da atılır.
 */
async function inTransaction<Result>(db: Db, run: (tx: Tx) => Promise<Result>, config: PgTransactionConfig): Promise<Result> {
  const client = await db.$client.connect();
  const ignore = () => {};
  client.on("error", ignore);
  let failed = false;
  try {
    return await drizzle({ client }).transaction(run, config);
  } catch (error) {
    failed = error instanceof DrizzleQueryError;
    throw error;
  } finally {
    client.off("error", ignore);
    client.release(failed);
  }
}

/** Yazan işlem. Her sorgu kendinden önce tamamlanmış yazmaları görür; sıraya sokan, `write`'ın aldığı satır kilididir. */
export const writeTransaction = <Result>(db: Db, run: (tx: Tx) => Promise<Result>) =>
  inTransaction(db, run, { isolationLevel: "read committed" });

/**
 * Birkaç sorguyla kurulan yanıtı tek bir anın verisiyle okur: araya giren yazma ya bütün sorgularda görünür ya hiçbirinde,
 * yani toplam ile kayıtlar birbirini tutar. Süren bir işlemin içinden çağrılınca o işlemde okur.
 */
export async function read<Result>(db: Reader, run: (tx: Tx) => Promise<Result>): Promise<Result> {
  if (db instanceof PgTransaction) return run(db);
  return inTransaction(db as Db, run, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/** Tek satır döndürmesi gereken yazmanın satırı. */
export function only<Row>(rows: Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error("Yazma satır döndürmedi");
  return row;
}
