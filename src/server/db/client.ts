import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./auth-schema.ts";

// src/server/db ve dist/server/db köke aynı uzaklıkta olduğu için ikisinde de doğru çıkar.
const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../../drizzle", import.meta.url));

export function openDatabase(path: string) {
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

  return { db, sqlite };
}

export type Db = ReturnType<typeof openDatabase>["db"];
export type Sqlite = ReturnType<typeof openDatabase>["sqlite"];
