import { type Db, openDatabase } from "../src/server/db/client.ts";

/** Göçleri ve tohumu çalışmış, boş ve yalnızca bu teste ait veritabanı. */
export async function openTestDatabase(): Promise<Db> {
  return openDatabase(":memory:").db;
}
