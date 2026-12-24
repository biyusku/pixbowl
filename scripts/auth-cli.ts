/**
 * Better Auth komut satırının okuduğu yapılandırma; uygulama bunu kullanmaz.
 * `pnpm db:generate` çalıştığında src/server/db/auth-schema.ts buradan üretilir.
 */
import { createAuth } from "../src/server/auth/auth.ts";
import { loadConfig } from "../src/server/config.ts";
import { openPool } from "../src/server/db/client.ts";

const config = loadConfig({
  APP_URL: "http://localhost:3000",
  // Üretim yalnızca şemaya bakar, veritabanına bağlanmaz.
  DATABASE_URL: "postgres://localhost/yok",
  BETTER_AUTH_SECRET: "yalnizca-sema-uretimi-icin-kullanilan-deger",
  GOOGLE_CLIENT_ID: "yok",
  GOOGLE_CLIENT_SECRET: "yok",
});

export const auth = createAuth({ config, db: openPool(config.databaseUrl) });
