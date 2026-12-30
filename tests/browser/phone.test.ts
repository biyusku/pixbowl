import type { CDPSession, Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openSite, type Site } from "./site.ts";

// Ana ekrana ekleme (docs/parca-4d.md, ölçüt 10, 11, 14): derlenmiş sunucuda, gerçek Chrome'la.

let site: Site;
let page: Page;
let cdp: CDPSession;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start();
  cdp = await page.context().newCDPSession(page);
});
afterAll(async () => {
  await site?.close();
});

const get = (path: string) => fetch(new URL(path, site.appUrl));
/** PNG'nin kendi başlığındaki boyu: "192x192". */
async function sizeOf(path: string): Promise<string> {
  const response = await get(path);
  expect([path, response.status, response.headers.get("content-type")]).toEqual([path, 200, "image/png"]);
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

test("derlenmiş sunucuda manifest ve bütün simgeler doğru türle gelir; gerçek boyları yazılanla aynıdır", async () => {
  const response = await get("/manifest.webmanifest");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toMatch(/^application\/manifest\+json/);
  expect(response.headers.get("cache-control")).toBe("no-cache");
  const manifest = (await response.json()) as { icons: { src: string; sizes: string; type: string; purpose?: string }[] };
  expect(manifest).toMatchObject({ id: "/", start_url: "/app", name: "Pixbowl", short_name: "Pixbowl", lang: "tr", display: "standalone", background_color: "#efe6d3" });
  expect(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([["192x192", undefined], ["512x512", undefined], ["512x512", "maskable"]]);
  for (const { src, sizes, type } of manifest.icons) expect([src, await sizeOf(src), type]).toEqual([src, sizes, "image/png"]);

  // Sayfanın kendi bağladıkları: sekme simgesi ve iPhone'un simgesi.
  const links = await page.locator("link[rel=icon], link[rel=apple-touch-icon]").evaluateAll((items) => items.map((item) => [item.getAttribute("href")!, item.getAttribute("sizes")!]));
  expect(links).toHaveLength(2);
  for (const [href, sizes] of links) expect(await sizeOf(href!)).toBe(sizes);
  expect((await get("/icons/olmayan.png")).status).toBe(404);
});

test("Chrome manifesti hatasız okur ve siteyi eklenebilir bulur", async () => {
  await page.goto(`${site.appUrl}/app`);
  const { url, errors } = await cdp.send("Page.getAppManifest");
  expect([url, errors]).toEqual([`${site.appUrl}/manifest.webmanifest`, []]);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Testin tarayıcısı gizli pencere gibi çalışır; Chrome orada hiçbir siteyi ekletmez. Site kaynaklı tek engel yoktur.
  expect(installabilityErrors.map(({ errorId }) => errorId)).toEqual(["in-incognito"]);
});

const section = () => page.getByRole("region", { name: "Telefona ekle" });
/** Chrome'un ekleme teklifi. Testin tarayıcısında kendiliğinden gelmez (gizli pencere), aynı adla ve biçimde gönderilir. */
const offerInstall = () =>
  page.evaluate(`(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = async () => { window.prompted = (window.prompted ?? 0) + 1; };
    dispatchEvent(event);
    return event.defaultPrevented;
  })()`);

test("Hesap'taki bölüm: tarayıcı teklif etmedikçe yoktur; teklif Hesap açılmadan gelse de düğme pencereyi açar", async () => {
  await page.goto(`${site.appUrl}/app`);
  await page.locator("main h1").waitFor();
  expect(await offerInstall()).toBe(true);
  await page.getByRole("link", { name: "Hesap", exact: true }).click();
  await section().waitFor();
  expect(await section().innerText()).toContain("Ana ekrana eklenince adres çubuğu olmadan, uygulama gibi açılır.");
  await section().getByRole("button", { name: "Ana ekrana ekle" }).click();
  expect(await page.evaluate("window.prompted")).toBe(1);
  // Teklif tek kullanımlıktır: çalışmayacak düğme durmaz, Chrome yenisini gönderince geri gelir.
  await section().waitFor({ state: "detached" });
  await offerInstall();
  await section().waitFor();
  await page.evaluate("dispatchEvent(new Event('appinstalled'))");
  await section().waitFor({ state: "detached" });

  await page.reload();
  await page.getByRole("button", { name: "Çıkış yap" }).waitFor();
  expect(await section().count()).toBe(0);
});

/** Aynı oturumla ayrı bir sekme; `script` sayfanın kendi betiğinden önce çalışır. */
async function anotherPage(options: { userAgent?: string; script?: string }) {
  const { script, ...rest } = options;
  const context = await page.context().browser()!.newContext({ ...rest, storageState: await page.context().storageState(), locale: "tr-TR" });
  if (script) await context.addInitScript(script);
  const opened = await context.newPage();
  await opened.goto(`${site.appUrl}/app/account`);
  await opened.getByRole("button", { name: "Çıkış yap" }).waitFor();
  return opened;
}

test("ana ekrandan açılınca bölüm yoktur, teklif gelse de", async () => {
  // Chrome'un öykünme araçları display-mode'u değiştiremiyor; yalnızca o sorgunun yanıtı değiştirilir.
  const script = `const real = matchMedia.bind(window);
    window.matchMedia = (query) => (query === "(display-mode: standalone)" ? { matches: true } : real(query));`;
  const app = await anotherPage({ script });
  await app.evaluate("dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }))");
  await app.waitForTimeout(100);
  expect(await app.getByRole("region", { name: "Telefona ekle" }).count()).toBe(0);
  await app.context().close();
});

test("iPhone'da düğme yerine tek cümle vardır; oradan eklenmişse o da yoktur", async () => {
  const userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
  const safari = await anotherPage({ userAgent });
  const inSafari = safari.getByRole("region", { name: "Telefona ekle" });
  expect(await inSafari.innerText()).toMatch(/^Telefona ekle\s+Paylaş’a, sonra “Ana Ekrana Ekle”ye dokun; [^.]+\.$/);
  expect(await inSafari.getByRole("button").count()).toBe(0);
  await safari.context().close();

  const added = await anotherPage({ userAgent, script: "Object.defineProperty(navigator, 'standalone', { value: true })" });
  expect(await added.getByRole("region", { name: "Telefona ekle" }).count()).toBe(0);
  await added.context().close();
});

test("çentikli telefonda sayfanın başı ve alt çubuk güvenli alanın dışına çıkmaz", async () => {
  await page.goto(`${site.appUrl}/app`);
  await page.locator("main h1").waitFor();
  const layout = () =>
    page.evaluate<{ title: number; nav: number }>(`({
      title: document.querySelector("main h1").getBoundingClientRect().top,
      nav: innerHeight - document.querySelector("nav a").getBoundingClientRect().bottom,
    })`);
  const plain = await layout();
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: 59, bottom: 34 } } as never);
  await expect.poll(async () => (await layout()).title - plain.title).toBeCloseTo(49, 0);
  const notched = await layout();
  expect(notched.title).toBeGreaterThanOrEqual(59);
  expect(notched.nav).toBeGreaterThanOrEqual(34);
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  expect(await page.evaluate(`parseFloat(getComputedStyle(document.querySelector("dialog > div")).paddingBottom)`)).toBeGreaterThanOrEqual(34);
  await page.keyboard.press("Escape");
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: {} } as never);
});

test("service worker kaydedilmez, betik ya da içerik güvenliği hatası çıkmaz", async () => {
  for (const path of ["/app", "/app/account", "/app/history"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("main h1").waitFor();
  }
  expect(await page.evaluate("navigator.serviceWorker.getRegistrations().then((list) => list.length)")).toBe(0);
  expect(await page.evaluate("caches.keys()")).toEqual([]);
  expect(site.pageErrors).toEqual([]);
});
