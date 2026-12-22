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
  expect(manifest).toMatchObject({ id: "/", start_url: "/", name: "Beslenme Takibi", short_name: "Beslenme", lang: "tr", display: "standalone", background_color: "#efe6d3" });
  expect(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose])).toEqual([["192x192", undefined], ["512x512", undefined], ["512x512", "maskable"]]);
  for (const { src, sizes, type } of manifest.icons) expect([src, await sizeOf(src), type]).toEqual([src, sizes, "image/png"]);

  // Sayfanın kendi bağladıkları: sekme simgesi ve iPhone'un simgesi.
  const links = await page.locator("link[rel=icon], link[rel=apple-touch-icon]").evaluateAll((items) => items.map((item) => [item.getAttribute("href")!, item.getAttribute("sizes")!]));
  expect(links).toHaveLength(2);
  for (const [href, sizes] of links) expect(await sizeOf(href!)).toBe(sizes);
  expect((await get("/simge/olmayan.png")).status).toBe(404);
});

test("Chrome manifesti hatasız okur ve siteyi eklenebilir bulur", async () => {
  await page.goto(site.appUrl);
  const { url, errors } = await cdp.send("Page.getAppManifest");
  expect([url, errors]).toEqual([`${site.appUrl}/manifest.webmanifest`, []]);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  // Testin tarayıcısı gizli pencere gibi çalışır; Chrome orada hiçbir siteyi ekletmez. Site kaynaklı tek engel yoktur.
  expect(installabilityErrors.map(({ errorId }) => errorId)).toEqual(["in-incognito"]);
});

test("çentikli telefonda sayfanın başı ve alt çubuk güvenli alanın dışına çıkmaz", async () => {
  await page.goto(site.appUrl);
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
  for (const path of ["/", "/hesap", "/gecmis"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("main h1").waitFor();
  }
  expect(await page.evaluate("navigator.serviceWorker.getRegistrations().then((list) => list.length)")).toBe(0);
  expect(await page.evaluate("caches.keys()")).toEqual([]);
  expect(site.pageErrors).toEqual([]);
});
