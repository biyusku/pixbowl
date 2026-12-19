/**
 * Better Auth komut satırının okuduğu yapılandırma; uygulama bunu kullanmaz.
 * `pnpm db:generate` çalıştığında src/server/db/auth-schema.ts buradan üretilir.
 */
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { createAuth } from "../src/server/auth/auth.ts";
import { loadConfig } from "../src/server/config.ts";
import * as schema from "../src/server/db/auth-schema.ts";

export const auth = createAuth({
  config: loadConfig({
    APP_URL: "http://localhost:3000",
    DATABASE_PATH: ":memory:",
    BETTER_AUTH_SECRET: "yalnizca-sema-uretimi-icin-kullanilan-deger",
  }),
  db: drizzle(new Database(":memory:"), { schema }),
});
