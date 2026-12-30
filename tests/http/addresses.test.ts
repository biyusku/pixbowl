import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { shownAccount } from "../../src/server/auth/shown-account.ts";
import { PAGES } from "../../src/server/http/pages.ts";
import { APP_URL, authorizeUrl, CHATGPT_CLIENT, CLAUDE_CLIENT, MCP_URL, pkce, requestToken, startApp, type TestApp } from "../helpers.ts";
import { openVisitor } from "../visitor.ts";

// Adresler (docs/parca-6e.md, "Ek: adresler İngilizce"). Beklenenler elle yazılıdır, koddaki listelerden okunmaz.

let app: TestApp;
let withoutLanding: TestApp;
const folder = mkdtempSync(join(tmpdir(), "adres-"));

function build(name: string) {
  const webRoot = join(folder, name);
  cpSync("src/web/public", webRoot, { recursive: true });
  writeFileSync(join(webRoot, "index.html"), "<head></head><body>uygulama</body>");
  return webRoot;
}
beforeAll(async () => {
  const webRoot = build("tam");
  mkdirSync(join(webRoot, "landing"));
  writeFileSync(join(webRoot, "landing/index.html"), "<head></head><body>karşılama</body>");
  app = await startApp({ webRoot });
  withoutLanding = await startApp({ webRoot: build("karsilamasiz") });
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Durum ve gidilecek adres, sunucunun yazdığı haliyle. */
const goes = async (path: string, method = "GET", from = app) => {
  const response = await from.fetch(`${APP_URL}${path}`, { method });
  return [response.status, response.headers.get("location")];
};

const ENGLISH = [
  "/app", "/app/week", "/app/targets", "/app/account", "/app/history", "/app/login", "/app/signup", "/app/reset-password",
  "/app/start", "/app/calculate", "/app/connect", "/app/consent", "/app/error", "/privacy",
];
/** 6e'den önce yayında olan sayfalar ve dosyalar. */
const MOVED = [
  ["/hafta", "/app/week"],
  ["/hedefler", "/app/targets"],
  ["/hesap", "/app/account"],
  ["/gecmis", "/app/history"],
  ["/giris", "/app/login"],
  ["/kayit", "/app/signup"],
  ["/parola", "/app/reset-password"],
  ["/basla", "/app/start"],
  ["/hesapla", "/app/calculate"],
  ["/bagla", "/app/connect"],
  ["/onay", "/app/consent"],
  ["/hata", "/app/error"],
  ["/gizlilik", "/privacy"],
  ["/paylasim.png", "/share.png"],
  ["/simge/32.png", "/icons/32.png"],
  ["/simge/180.png", "/icons/180.png"],
  ["/simge/192.png", "/icons/192.png"],
  ["/simge/512.png", "/icons/512.png"],
  ["/simge/maske-512.png", "/icons/maskable-512.png"],
] as const;

test("sayfaların listesi budur; hepsi açılır", async () => {
  expect(PAGES).toEqual(ENGLISH);
  for (const path of ENGLISH) expect(await goes(path), path).toEqual([200, null]);
});

test.each(MOVED)("%s kalıcı olarak %s adresine bir kerede gider, o da açılır", async (old, now) => {
  for (const method of ["GET", "HEAD"]) expect(await goes(old, method), method).toEqual([301, now]);
  expect(await goes(now)).toEqual([200, null]);
});

test("her simgenin eski adresi de vardır", () => {
  const files = readdirSync("src/web/public", { recursive: true }).map(String).filter((name) => name.endsWith(".png"));
  expect(files.map((name) => `/${name}`).sort()).toEqual(MOVED.map(([, now]) => now as string).filter((now) => now.endsWith(".png")).sort());
});

test.each([
  ["/hafta?gun=2026-12-28", "/app/week?day=2026-12-28"],
  ["/?gun=2026-12-28", "/app?day=2026-12-28"],
  ["/?utm=a&gun=2026-12-28", "/app?utm=a&day=2026-12-28"],
  ["/gizlilik?sekme", "/privacy?tab"],
  ["/giris?silindi", "/app/login?deleted"],
  ["/hesapla?profil", "/app/calculate?profile"],
  ["/basla?profil&sig=x", "/app/start?profile&sig=x"],
  // Adı değil değeri ya da adının bir parçası eski söz olan parametre değişmez.
  ["/giris?state=gun&x=a?gun=1&gunluk=1&xgun=2&gun%20=3", "/app/login?state=gun&x=a?gun=1&gunluk=1&xgun=2&gun%20=3"],
  // Çözülüp yeniden yazılsaydı hepsi değişirdi: artı, boşluk, küçük harfli kaçış, boş değer, yineleme, sıra.
  ["/onay?scope=a+b%20c&redirect_uri=https%3a%2F%2Fclaude.ai%2fx&z=&z&a=1&a=2&sig=A%2Bb/c==~*()", "/app/consent?scope=a+b%20c&redirect_uri=https%3a%2F%2Fclaude.ai%2fx&z=&z&a=1&a=2&sig=A%2Bb/c==~*()"],
])("%s → %s", async (old, now) => expect(await goes(old)).toEqual([301, now]));

test("gidilecek yer istekten üretilmez", async () => {
  for (const path of [
    "//baska.site", "/\\baska.site", "/%5Cbaska.site", "/%2F%2Fbaska.site", "//baska.site/hafta", "/hafta//baska.site", "/hafta/%5C%5Cbaska.site",
    "/hafta/", "/hafta/..//baska.site", "/simge/", "/simge/..%2f..%2findex.html", "/simge/olmayan.png", "/constructor", "/__proto__",
  ]) {
    const [status, location] = await goes(path);
    expect([path, status, location]).toEqual([path, 404, null]);
  }
  for (const [path, page] of [["/hafta", "/app/week"], ["/giris", "/app/login"], ["/?gun=1&next=", "/app"]] as const) {
    for (const target of ["//baska.site", "https://baska.site", "\\\\baska.site", "%0d%0aLocation:%20https://baska.site"]) {
      const [status, location] = await goes(`${path}${path.includes("?") ? "" : "?next="}${target}`);
      expect(status).toBe(301);
      expect(String(location).startsWith(`${page}?`), String(location)).toBe(true);
      expect(new URL(String(location), APP_URL).origin).toBe(APP_URL);
    }
  }
});

test("yalnızca okuma yönlenir; hiç yayınlanmamış ara adresler ve /app altındaki bilinmeyen yol yoktur", async () => {
  expect(await goes("/hafta", "POST")).toEqual([404, null]);
  for (const path of ["/login", "/week", "/account", "/consent", "/app/hafta", "/app/olmayan", "/application"]) expect(await goes(path), path).toEqual([404, null]);
});

test("ana adres şimdilik ve geçici olarak Türkçe karşılamaya gider; girişli de girişsiz de", async () => {
  expect(await goes("/")).toEqual([302, "/tr"]);
  expect(await goes("/", "HEAD")).toEqual([302, "/tr"]);
  expect(await goes("/?utm=a%20b")).toEqual([302, "/tr?utm=a%20b"]);
  const signedIn = await app.fetch("/", { headers: { cookie: await app.signIn() } });
  expect([signedIn.status, signedIn.headers.get("location")]).toEqual([302, "/tr"]);
  expect(await goes("/tr")).toEqual([200, null]);
});

test("karşılama derlenmemişse ana adres uygulamaya gider, /tr yoktur, gerisi aynıdır", async () => {
  expect(await goes("/", "GET", withoutLanding)).toEqual([302, "/app"]);
  expect(await goes("/tr", "GET", withoutLanding)).toEqual([404, null]);
  expect(await goes("/?gun=2026-12-28", "GET", withoutLanding)).toEqual([301, "/app?day=2026-12-28"]);
  expect(await goes("/hafta", "GET", withoutLanding)).toEqual([301, "/app/week"]);
  for (const path of ENGLISH) expect(await goes(path, "GET", withoutLanding), path).toEqual([200, null]);
});

test("/app/ da açılır; uygulamanın tamamı arama motorlarına kapalı, karşılama ve Gizlilik açıktır", async () => {
  expect(await goes("/app/?day=2026-12-28")).toEqual([301, "/app?day=2026-12-28"]);
  const robots = async (path: string) => (await app.fetch(path)).headers.get("x-robots-tag");
  for (const path of [...ENGLISH.filter((path) => path !== "/privacy"), "/app/", "/app/olmayan"]) expect(await robots(path), path).toBe("noindex");
  for (const path of ["/", "/tr", "/privacy"]) expect(await robots(path), path).toBeNull();
});

test("asistanların bildiği adresler değişmez", async () => {
  const read = async (path: string) => (await (await app.fetch(path)).json()) as Record<string, unknown>;
  expect(await read("/.well-known/oauth-protected-resource/mcp")).toMatchObject({ resource: "https://beslenme.test/mcp", authorization_servers: ["https://beslenme.test/api/auth"] });
  expect(await read("/.well-known/oauth-authorization-server/api/auth")).toMatchObject({
    issuer: "https://beslenme.test/api/auth",
    authorization_endpoint: "https://beslenme.test/api/auth/oauth2/authorize",
    token_endpoint: "https://beslenme.test/api/auth/oauth2/token",
  });
  expect((await app.fetch("/mcp", { method: "POST" })).status).toBe(401);
});

describe("eski sürümü açıkken bağlamakta olan kişi", () => {
  test.each([
    ["Claude", CLAUDE_CLIENT],
    ["ChatGPT", CHATGPT_CLIENT],
  ])("%s: imzalı istek eski giriş ve eski izin adresinden geçip jetona varır", async (_, client) => {
    const visitor = openVisitor(app);
    await visitor.signUp(`${client.client_name}@ornek.test`.toLowerCase(), " güneşli bir PAZAR");
    visitor.jar.clear();
    const { verifier, challenge } = pkce();
    const asked = (await visitor.visit(authorizeUrl({ client, challenge }))).location!;
    expect(asked.pathname).toBe("/app/login");

    const signIn = (await visitor.visit(`/giris${asked.search}`)).location!;
    expect(signIn.href).toBe(asked.href);
    const { data } = await visitor.enter(`${client.client_name}@ornek.test`.toLowerCase(), " güneşli bir PAZAR", { oauth_query: signIn.search.slice(1) });
    const permission = new URL(data.url ?? "", APP_URL);
    expect(permission.pathname).toBe("/app/consent");

    const page = (await visitor.visit(`/onay${permission.search}`)).location!;
    expect(page.href).toBe(permission.href);
    const { email } = (await (await visitor.visit(`/api/consent${page.search}`)).response.json()) as { email: string };
    const allowed = await visitor.ask("/api/auth/oauth2/consent", { accept: true, oauth_query: page.search.slice(1) }, shownAccount(email));
    const callback = new URL(allowed.data.url ?? "");
    const redirect_uri = client.redirect_uris[0]!;
    expect(`${callback.origin}${callback.pathname}`).toBe(redirect_uri);
    const { status, body } = await requestToken(app, {
      client_id: client.client_id, grant_type: "authorization_code", code: callback.searchParams.get("code")!, redirect_uri, code_verifier: verifier, resource: MCP_URL,
    });
    expect([status, typeof body.access_token, typeof body.refresh_token]).toEqual([200, "string", "string"]);
  });
});
