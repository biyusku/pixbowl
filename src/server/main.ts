import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createAuth } from "./auth/auth.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/client.ts";
import { createApp } from "./http/app.ts";

const config = loadConfig(process.env);
const { db, sqlite } = openDatabase(config.databasePath);
const auth = createAuth({ config, db });
// Yapılandırma ya da şema hatası ilk istekte değil, açılışta ortaya çıksın.
await auth.$context;

const webRoot = fileURLToPath(new URL("../../dist/web", import.meta.url));
const app = createApp({ config, auth, sqlite, webRoot });

const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  console.log(JSON.stringify({ event: "start", port, appUrl: config.appUrl, setupOpen: config.setupToken !== undefined }));
});

// Railway yeniden yayınlarken SIGTERM gönderir; açık istekler bitsin, WAL dosyası düzgün kapansın.
function shutdown() {
  server.close(() => {
    sqlite.close();
    process.exit(0);
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
