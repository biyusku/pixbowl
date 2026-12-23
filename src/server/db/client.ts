import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import * as schema from "./auth-schema.ts";
import { sql } from "drizzle-orm";
import { seedDatabase } from "./seed.ts";

// src/server/db ve dist/server/db köke aynı uzaklıkta olduğu için ikisinde de doğru çıkar.
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../drizzle", import.meta.url));

export function openDatabase(path: string): { db: Db; sqlite: Sqlite } {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");

  // Drizzle bir SQLite tablosunu değiştirirken onu silip yeniden kurabiliyor. Yabancı anahtarlar
  // o sırada açık olsaydı silme, bağlı satırlara da yayılırdı (PRAGMA işlem içinde etkisizdir).
  sqlite.pragma("foreign_keys = OFF");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  const broken = sqlite.pragma("foreign_key_check") as unknown[];
  if (broken.length > 0) {
    sqlite.close();
    throw new Error(`Göçten sonra ${broken.length} satırda kopuk yabancı anahtar var`);
  }
  sqlite.pragma("foreign_keys = ON");
  seedDatabase(db);

  return { db, sqlite };
}

export type Sqlite = Database.Database;
export type Db = BetterSQLite3Database<typeof schema> & { $client: Sqlite };
/** Okuma fonksiyonları hem doğrudan veritabanını hem de süren bir işlemi kabul eder. */
export type Reader = BaseSQLiteDatabase<"sync", Database.RunResult, typeof schema>;

/** Tek satır döndürmesi gereken yazmanın satırı. */
export function only<Row>(rows: Row[]): Row {
  const [row] = rows;
  if (row === undefined) throw new Error("Yazma satır döndürmedi");
  return row;
}

let last: Promise<unknown> = Promise.resolve();
/** Tek bağlantı olduğu için eşzamansız işlemler sıraya girer. Postgres'e geçince kalkar. */
export function inTransaction<Result>(db: Db, run: (tx: Reader) => Promise<Result>): Promise<Result> {
  const result = last.then(async () => {
    db.run(sql`begin immediate`);
    try {
      const response = await run(db);
      db.run(sql`commit`);
      return response;
    } catch (error) {
      db.run(sql`rollback`);
      throw error;
    }
  });
  last = result.catch(() => {});
  return result;
}
