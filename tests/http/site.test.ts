import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { startApp } from "../helpers.ts";
import { startSite } from "./helpers.ts";

// Sitenin sürümü (docs/parca-4d.md, "Yeni sürüm"). Gerçek derlemeyle davranışı tests/browser/version.test.ts'te.

const folders: string[] = [];
/** İçinde yalnızca sayfa olan derlenmiş site klasörü. */
function build(script: string) {
  const folder = mkdtempSync(join(tmpdir(), "site-"));
  folders.push(folder);
  writeFileSync(join(folder, "index.html"), `<!doctype html><html><head><script src="/assets/${script}"></script></head><body></body></html>`);
  return folder;
}
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** Aynı derlemeyi sunan sunucunun sayfasında ve API yanıtında yazan sürümler. */
async function versions(webRoot: string) {
  const app = await startApp({ webRoot });
  const { call } = await startSite(app);
  const page = await (await app.fetch("/hafta")).text();
  return { page: page.match(/<meta name="site-version" content="([0-9a-f]+)" \/>/)?.[1], api: (await call("GET", "/api/meta")).headers.get("site-version") };
}

test("sayfa ve API aynı sürümü söyler; site değişince değişir, sunucu yeniden açılınca değişmez", async () => {
  const first = await versions(build("index-a.js"));
  expect(first.page).toMatch(/^[0-9a-f]{12}$/);
  expect(first.api).toBe(first.page);
  expect(await versions(build("index-a.js"))).toEqual(first);
  const second = await versions(build("index-b.js"));
  expect(second.api).toBe(second.page);
  expect(second.api).not.toBe(first.api);
});

test("MCP, sağlık denetimi ve kimlik yanıtları sürüm taşımaz", async () => {
  const app = await startApp({ webRoot: build("index-a.js") });
  for (const path of ["/mcp", "/health", "/.well-known/oauth-protected-resource", "/api/auth/get-session"]) {
    expect((await app.fetch(path)).headers.has("site-version"), path).toBe(false);
  }
});

test("derlenmiş site yokken (geliştirme) sunucu açılır, sürüm yazmaz", async () => {
  const { call } = await startSite(await startApp({ webRoot: join(tmpdir(), "olmayan-klasor") }));
  const { status, headers } = await call("GET", "/api/meta");
  expect([status, headers.has("site-version")]).toEqual([200, false]);
});

test("ana ekrana ekleme dosyaları: manifest her seferinde sorulur, simge bir gün, özetli dosya bir yıl saklanır", async () => {
  const webRoot = build("index-a.js");
  for (const folder of ["simge", "assets"]) mkdirSync(join(webRoot, folder));
  for (const file of ["manifest.webmanifest", "simge/ana-192.png", "assets/index-a.js"]) writeFileSync(join(webRoot, file), "x");
  const app = await startApp({ webRoot });
  const cacheOf = async (path: string) => {
    const response = await app.fetch(path);
    return [response.status, response.headers.get("cache-control")];
  };
  expect(await cacheOf("/manifest.webmanifest")).toEqual([200, "no-cache"]);
  expect(await cacheOf("/simge/ana-192.png")).toEqual([200, "public, max-age=86400"]);
  expect(await cacheOf("/assets/index-a.js")).toEqual([200, "public, max-age=31536000, immutable"]);
});
