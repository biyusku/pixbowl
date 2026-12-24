import { serveStatic } from "@hono/node-server/serve-static";
import { APIError } from "better-auth/api";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { Auth } from "../auth/auth.ts";
import { readConsentRequest } from "../auth/consent.ts";
import { GOOGLE_RETURN_PATH, returnFromGoogle } from "../auth/google.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { createMcpEndpoint, type RegisterTools } from "../mcp/handler.ts";
import { unexpectedError } from "../unexpected-error.ts";
import { limitAuth } from "./limits.ts";
import { createNutritionApi } from "./nutrition-api.ts";
import { PAGES } from "./pages.ts";
import { readSitePage } from "./site.ts";

export type AppDeps = {
  config: Config;
  auth: Auth;
  db: Db;
  /** Derlenmiş sitenin klasörü. Verilmezse yalnızca API ve MCP sunulur. */
  webRoot?: string;
  /** Yalnızca testler değiştirir; verilmezse gerçek araçlar eklenir. */
  registerTools?: RegisterTools;
};

export function createApp({ config, auth, db, webRoot, registerTools }: AppDeps) {
  const app = new Hono();
  const site = webRoot === undefined ? undefined : readSitePage(webRoot);

  app.use(async (c, next) => {
    const start = performance.now();
    await next();
    if (c.req.path === "/health") return;
    // Sorgu bölümü yazılmaz: OAuth adreslerinde yetki kodu ve state taşır.
    const ms = Math.round(performance.now() - start);
    console.log(JSON.stringify({ event: "http", method: c.req.method, path: c.req.path, status: c.res.status, ms }));
  });
  app.use(
    secureHeaders({
      // Onay sayfası başka bir sitenin çerçevesine gömülüp kullanıcıya tıklatılamasın.
      xFrameOptions: "DENY",
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
      // Geri dönüş adresindeki imzalı sorgu başka siteye sızmasın.
      referrerPolicy: "no-referrer",
    }),
  );
  app.use(bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: "payload_too_large" }, 413) }));

  app.get("/health", async (c) => {
    try {
      await db.execute(sql`select 1`);
    } catch (error) {
      unexpectedError("database_unreachable", { path: c.req.path }, error);
      return c.json({ status: "database_unreachable" }, 503);
    }
    return c.json({ status: "ok" });
  });

  const mcp = createMcpEndpoint(auth, config, db, registerTools);
  app.all("/mcp", (c) => mcp(c.req.raw));

  app.use("/api/auth/*", limitAuth());
  app.all("/.well-known/*", (c) => auth.handler(c.req.raw));
  app.get(GOOGLE_RETURN_PATH, (c) => returnFromGoogle(auth, c.req.raw));
  app.all("/api/auth/*", (c) => auth.handler(c.req.raw));

  app.get("/api/setup", (c) => c.json({ open: config.setupToken !== undefined }));
  app.get("/api/consent", async (c) => {
    const request = await readConsentRequest(auth, new URL(c.req.url).searchParams, c.req.raw.headers);
    return request ? c.json(request) : c.json({ error: "invalid_request" }, 400);
  });
  app.route("/api", createNutritionApi({ auth, config, db, siteVersion: site?.version }));

  if (webRoot && site) {
    // Derlenen dosyaların adında içerik özeti var; içerik değişince ad da değişir.
    app.use(
      "/assets/*",
      serveStatic({
        root: webRoot,
        onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
      }),
    );
    // Ana ekrana ekleme (src/web/public). Adları sabittir, eklenmiş uygulama onları bu adla yeniden okur; o yüzden
    // manifest her seferinde sorulur, simgeler bir gün saklanır.
    const named = (cache: string) => serveStatic({ root: webRoot, onFound: (_path, c) => c.header("Cache-Control", cache) });
    app.get("/manifest.webmanifest", named("no-cache"));
    app.get("/simge/*", named("public, max-age=86400"));
    for (const page of PAGES) {
      app.get(page, (c) => {
        c.header("Cache-Control", "no-cache");
        return c.html(site.html);
      });
    }
  }

  app.onError((error, c) => {
    if (error instanceof APIError) return c.json({ error: error.message }, error.statusCode as 400);
    return c.json(unexpectedError("http_error", { method: c.req.method, path: c.req.path }, error), 500);
  });

  return app;
}
