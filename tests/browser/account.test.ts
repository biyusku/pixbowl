import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { decorations } from "./plain.ts";
import { openSite, type Site } from "./site.ts";

// Hesap sayfası (docs/parca-5b.md): kim olduğu, verisini indirme, çıkış ve silme.

let site: Site;
let page: Page;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start();
});
afterAll(() => site?.close());

const main = () => page.locator("main");
async function openAccount() {
  await page.goto(`${site.appUrl}/hesap`);
  await main().getByText("@").first().waitFor();
}

test("ad ve e-posta en üsttedir; adı olmayan hesapta yalnızca e-posta görünür", async () => {
  await openAccount();
  expect(await main().innerText()).toMatch(/^Hesap\s+Deniz Yılmaz\s+deniz@example\.com\s+Geçmiş/);
  expect(await decorations(page)).toEqual([]);
  // Google'da adı boş, e-postası uzun olan kişi.
  const email = `${"uzun.bir.ad".repeat(5)}@example.com`;
  site.chooseInGoogle({ sub: "4001", email, name: "" });
  await page.goto(`${site.appUrl}/giris`);
  await page.getByRole("button", { name: "Google ile devam et" }).click();
  await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
  await page.setViewportSize({ width: 360, height: 780 });
  await openAccount();
  expect((await main().innerText()).split(/\s+/).slice(0, 3)).toEqual(["Hesap", email, "Geçmiş"]);
  expect(await page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")).toBe(true);
});

test("verilerimi indir: tarihli tek dosya, sayfadan ayrılmadan; bağlantı yoksa söylenir ve yeniden denenir", async () => {
  await openAccount();
  const button = page.getByRole("button", { name: /^Verilerimi indir/ });
  await page.context().setOffline(true);
  await button.click();
  await main().getByText("Sunucuya ulaşılamadı.").last().waitFor();
  await page.context().setOffline(false);
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(file.suggestedFilename()).toMatch(/^beslenme-\d{4}-\d\d-\d\d\.json$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(JSON.parse(text)).toMatchObject({ format_version: 1, entries: [], profile: { time_zone: "Europe/Istanbul" } });
  // Düz metin olarak da okunur: Türkçe harfler kaçışsız, satırlar ayrı.
  expect(text).toContain('\n{"key":"energy","name":"Kalori","unit":"kcal"}');
  expect(new URL(page.url()).pathname).toBe("/hesap");
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("bağlantı yokken çıkış yapılamadığı söylenir", async () => {
  await openAccount();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  expect(await page.getByRole("alert").last().innerText()).toBe("Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await page.waitForURL(`${site.appUrl}/giris`);
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
