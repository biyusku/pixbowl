import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createAuth } from "./auth/auth.ts";
import { loadConfig } from "./config.ts";
import { openPool, prepareDatabase } from "./db/client.ts";
import { createApp } from "./http/app.ts";
import { unexpectedError } from "./unexpected-error.ts";

const config = loadConfig(process.env);
try {
  await prepareDatabase(config.databaseUrl);
} catch (error) {
  // Hatanın iletisi değil türü ve kodu yazılır: iletide bağlantının ayrıntıları olabilir.
  unexpectedError("startup_failed", { step: "database" }, error);
  process.exit(1);
}
const db = openPool(config.databaseUrl);
const auth = createAuth({ config, db });
// Yapılandırma ya da şema hatası ilk istekte değil, açılışta ortaya çıksın.
await auth.$context;

const webRoot = fileURLToPath(new URL("../../dist/web", import.meta.url));
const app = createApp({ config, auth, db, webRoot });

/** Yanıtı henüz hazır olmayan istekler. */
const open = new Set<Promise<Response>>();
const server = serve(
  {
    port: config.port,
    fetch: (request, env) => {
      const response = Promise.resolve(app.fetch(request, env));
      open.add(response);
      const done = () => open.delete(response);
      response.then(done, done);
      return response;
    },
  },
  ({ port }) => {
    console.log(JSON.stringify({ event: "start", port, appUrl: config.appUrl, setupOpen: config.setupToken !== undefined }));
  },
);

const GRACE_MS = 3_000;

// Railway yeniden yayınlarken SIGTERM gönderir: yeni istek alınmaz, açık istekler biter, sonra havuz kapanır.
// Tarayıcının önceden açıp hiç istek göndermediği bağlantıyı Node boşta saymaz ve bir dakikadan uzun bekler; süre
// dolunca kalan bağlantılar kesilir, ama yanıtı hâlâ hazırlanan istek (en çok veritabanının süresi kadar) beklenir.
function shutdown() {
  const cutRemaining = () => "closeAllConnections" in server && server.closeAllConnections();
  setTimeout(() => void Promise.allSettled(open).then(() => setImmediate(cutRemaining)), GRACE_MS).unref();
  server.close(() => void db.$client.end().finally(() => process.exit(0)));
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
