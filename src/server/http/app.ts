import { serveStatic } from "@hono/node-server/serve-static";
import { APIError } from "better-auth/api";
import { getSessionCookie } from "better-auth/cookies";
import { sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { createAttempts } from "../auth/attempts.ts";
import type { Auth } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { createMcpEndpoint, type RegisterTools } from "../mcp/handler.ts";
import { unexpectedError } from "../unexpected-error.ts";
import { createAuthEndpoints } from "./auth-endpoints.ts";
import { createNutritionApi } from "./nutrition-api.ts";
import { newAddressOf } from "./old-addresses.ts";
import { APP_PATHS, LANDING_TR, PAGE, PAGES } from "./pages.ts";
import { readSitePage, type SitePage } from "./site.ts";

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
  const site = webRoot === undefined ? undefined : readSitePage(webRoot, config);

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

  app.all("/.well-known/*", (c) => auth.handler(c.req.raw));
  const attempts = createAttempts();
  app.route("/", createAuthEndpoints({ auth, config, db, attempts }));
  app.route("/api", createNutritionApi({ auth, config, db, attempts, siteVersion: site?.version }));

  if (webRoot !== undefined) {
    app.use(APP_PATHS, async (c, next) => {
      await next();
      c.header("X-Robots-Tag", "noindex");
    });
    const search = (c: Context) => /\?.*/s.exec(c.req.url)?.[0] ?? "";
    app.get("*", async (c, next) => {
      const address = newAddressOf(c.req.path, search(c));
      if (address === undefined) return next();
      return c.redirect(address, 301);
    });
    // Ana adres İngilizce karşılamanın yeridir (docs/parca-6e.md, "Ek"). O yazılana kadar Türkçesine, karşılama
    // yoksa uygulamaya gidilir. Kalıcı değildir: tarayıcı saklarsa İngilizcesi yayına girince onu göremezdi.
    app.get("/", (c) => c.redirect(`${site?.landing ? LANDING_TR : PAGE.today}${search(c)}`, 302));
    app.get(`${PAGE.today}/`, (c) => c.redirect(`${PAGE.today}${search(c)}`, 301));
  }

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
    for (const path of ["/icons/*", "/share.png"]) app.get(path, named("public, max-age=86400"));
    const send = ({ html, signedOutHtml }: SitePage) => (c: Context) => {
      c.header("Cache-Control", "no-cache");
      c.header("Vary", "Cookie");
      // Çerezin geçerliliğine burada bakılmaz, yalnızca sayfanın hangi hali olacağını seçer; veriyi uçlar korur.
      return c.html(getSessionCookie(c.req.raw) ? html : signedOutHtml);
    };
    for (const page of PAGES) app.get(page, send(site));
    if (site.landing) app.get(LANDING_TR, send(site.landing));
  }

  app.onError((error, c) => {
    if (error instanceof APIError) return c.json({ error: error.message }, error.statusCode as 400);
    return c.json(unexpectedError("http_error", { method: c.req.method, path: c.req.path }, error), 500);
  });

  return app;
}
