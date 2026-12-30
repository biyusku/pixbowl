import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openSite, type Site } from "./site.ts";

// Yayından sonra açık duran site (docs/parca-4d.md, ölçüt 13). Yeni yayın, sunucunun yanıtlarında sürümü
// değiştirerek canlandırılır: API başlığı ve sayfadaki etiket birlikte değişir, gerisi gerçek sunucudur.

let site: Site;
let page: Page;
let published: string | undefined;
let loads = 0;

const dialog = () => page.getByRole("dialog");
const nav = (name: string) => page.getByRole("navigation", { name: "Sayfalar" }).getByRole("link", { name, exact: true });
const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
/** Yeni sürüm yayında; açık sayfa bunu öne gelince attığı ilk istekten öğrenir. */
async function publish(version: string) {
  published = version;
  const heard = page.waitForResponse((response) => response.url().includes("/api/meta"));
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await (await heard).finished();
  await page.waitForTimeout(100);
}

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start();
  await page.route("**/*", async (route) => {
    const request = route.request();
    const isPage = request.resourceType() === "document";
    if (isPage) loads++;
    if (!published || !(isPage || /\/api\/(?!auth)/.test(request.url()))) return route.continue();
    const response = await route.fetch();
    const headers = { ...response.headers(), ...(isPage ? {} : { "site-version": published }) };
    const body = (await response.text()).replace(/(name="site-version" content=")[^"]+/, `$1${published}`);
    return route.fulfill({ response, headers, body });
  });
});
afterAll(async () => {
  await site?.close();
});
beforeEach(async () => {
  published = undefined;
  await page.goto(`${site.appUrl}/app`);
  await heading("Bugün");
  loads = 0;
});

test("sürüm aynıyken hiçbir geçiş tam yükleme değildir", async () => {
  await nav("Hafta").click();
  await heading("Hafta");
  await nav("Hesap").click();
  await heading("Hesap");
  await page.goBack();
  await heading("Hafta");
  expect(loads).toBe(0);
});

test("yeni sürüm yayınlanınca sayfa kendiliğinden yenilenmez; sonraki geçiş tam yüklemedir, bir kez", async () => {
  await publish("yeni-1");
  await page.waitForTimeout(300);
  expect(loads).toBe(0);
  await nav("Hedefler").click();
  await heading("Hedefler");
  expect([loads, new URL(page.url()).pathname]).toEqual([1, "/app/targets"]);
  await nav("Hafta").click();
  await heading("Hafta");
  await nav("Bugün").click();
  await heading("Bugün");
  await page.waitForTimeout(300);
  expect(loads).toBe(1);
});

test("geri düğmesi de geçiştir", async () => {
  await nav("Hafta").click();
  await heading("Hafta");
  await publish("yeni-2");
  await page.goBack();
  await heading("Bugün");
  expect([loads, new URL(page.url()).pathname]).toEqual([1, "/app"]);
});

test("Ekle'ye başka sayfadan basılınca yeni sürümle ekleme penceresi açılır", async () => {
  await nav("Hafta").click();
  await heading("Hafta");
  await publish("yeni-3");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await dialog().getByRole("searchbox").waitFor();
  expect([loads, new URL(page.url()).pathname]).toEqual([1, "/app"]);
  // İstek bir kereliktir: yenileyince pencere yeniden açılmaz.
  await page.keyboard.press("Escape");
  await page.reload();
  await heading("Bugün");
  await page.waitForTimeout(300);
  expect(await dialog().count()).toBe(0);
});

test("pencere açıkken yenilenmez, yarım form durur; kapandıktan sonraki geçiş yükler", async () => {
  await nav("Hafta").click();
  await heading("Hafta");
  await nav("Bugün").click();
  await heading("Bugün");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await dialog().getByText("Serbest kayıt", { exact: true }).click();
  await dialog().getByLabel("Ad", { exact: true }).fill("Yarım çorba");
  await publish("yeni-4");
  await page.waitForTimeout(300);
  expect(loads).toBe(0);
  expect(await dialog().getByLabel("Ad", { exact: true }).inputValue()).toBe("Yarım çorba");
  // Pencere açıkken geri düğmesine basılsa da yüklenmez.
  await page.goBack();
  await heading("Hafta");
  expect(loads).toBe(0);
  expect(await dialog().count()).toBe(0);
  await nav("Hesap").click();
  await heading("Hesap");
  expect(loads).toBe(1);
});

test("bağlantı yokken eski kodla geçilir, bağlantı dönünce yüklenir", async () => {
  await publish("yeni-5");
  await page.context().setOffline(true);
  await nav("Hesap").click();
  await heading("Hesap");
  expect(loads).toBe(0);
  await page.context().setOffline(false);
  await nav("Hafta").click();
  await heading("Hafta");
  expect(loads).toBe(1);
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
