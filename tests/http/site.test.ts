import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { PAGES } from "../../src/server/http/pages.ts";
import { readSitePage } from "../../src/server/http/site.ts";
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
  const page = await (await app.fetch("/app/week")).text();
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

test("aydınlatma metnindeki ad ve adres sayfaya sunucunun ayarından, zararsız biçimde yazılır; yoksa yazılmaz", () => {
  const webRoot = build("index-a.js");
  const html = readSitePage(webRoot, { appUrl: "https://ornek.app", controller: { name: `Ada "Lale" & <b>$&</b>`, email: "ad@example.com" } })!.html;
  expect(html).toContain(`<meta name="controller-name" content="Ada &#34;Lale&#34; &#38; &#60;b&#62;$&#38;&#60;/b&#62;" />`);
  expect(html).toContain(`<meta name="contact-email" content="ad@example.com" />`);
  expect(readSitePage(webRoot, { appUrl: "https://ornek.app", controller: {} })!.html).not.toMatch(/controller-name|contact-email/);
});

test("paylaşım görselinin adresi sitenin tam adresiyle yazılır", () => {
  const webRoot = build("index-a.js");
  writeFileSync(join(webRoot, "index.html"), `<head><meta property="og:image" content="/share.png" /></head>`);
  const { html, signedOutHtml } = readSitePage(webRoot, { appUrl: "https://ornek.app", controller: {} })!;
  for (const page of [html, signedOutHtml]) expect(page).toContain(`<meta property="og:image" content="https://ornek.app/share.png" />`);
});

test("sayfa oturum çerezi olmayana bunu söyler", async () => {
  const app = await startApp({ webRoot: build("index-a.js") });
  const { cookie } = await startSite(app);
  for (const path of PAGES) {
    const visitor = await app.fetch(path);
    expect(visitor.headers.get("vary"), path).toContain("Cookie");
    expect(await visitor.text(), path).toContain(`<meta name="signed-out" content="true" />`);
    expect(await (await app.fetch(path, { headers: { cookie } })).text(), path).not.toContain("signed-out");
  }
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
  for (const folder of ["icons", "assets"]) mkdirSync(join(webRoot, folder));
  for (const file of ["manifest.webmanifest", "icons/192.png", "assets/index-a.js"]) writeFileSync(join(webRoot, file), "x");
  const app = await startApp({ webRoot });
  const cacheOf = async (path: string) => {
    const response = await app.fetch(path);
    return [response.status, response.headers.get("cache-control")];
  };
  expect(await cacheOf("/manifest.webmanifest")).toEqual([200, "no-cache"]);
  expect(await cacheOf("/icons/192.png")).toEqual([200, "public, max-age=86400"]);
  expect(await cacheOf("/assets/index-a.js")).toEqual([200, "public, max-age=31536000, immutable"]);
});

test("karşılama: üstteki düğmeleri oturum çerezi seçer, asıl adresi /tr'dir; kapatılınca yoktur", async () => {
  const webRoot = build("index-a.js");
  mkdirSync(join(webRoot, "landing"));
  const both = "<p>önce</p>\n  <!-- signed-out --><a>gir</a><!-- /signed-out -->\n  <i>ara</i><!-- signed-out --><a>aç</a>\n<!-- /signed-out --><!-- signed-in --><b>uygulama</b><!-- /signed-in --><p>sonra</p>";
  writeFileSync(join(webRoot, "landing/index.html"), `<head><meta property="og:image" content="/share.png" /></head><body>${both}</body>`);
  const app = await startApp({ webRoot });
  const { cookie } = await startSite(app);
  const open = async (headers = {}) => {
    const response = await app.fetch("/tr", { headers });
    expect([response.status, response.headers.get("vary"), response.headers.get("cache-control")]).toEqual([200, expect.stringContaining("Cookie"), "no-cache"]);
    const html = await response.text();
    expect(html).toContain(`<link rel="canonical" href="https://beslenme.test/tr" />`);
    expect(html).toContain(`content="https://beslenme.test/share.png"`);
    return html.replace(/<!--.*?-->/g, "").replace(/^.*<body>|<\/body>.*$|\n */gs, "");
  };
  expect(await open()).toBe("<p>önce</p><a>gir</a><i>ara</i><a>aç</a><p>sonra</p>");
  expect(await open({ cookie })).toBe("<p>önce</p><i>ara</i><b>uygulama</b><p>sonra</p>");
  expect(readSitePage(webRoot, { appUrl: "https://ornek.app", landing: false, controller: {} })!.landing).toBeUndefined();
});
