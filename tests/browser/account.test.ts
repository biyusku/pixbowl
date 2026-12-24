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

test("bağlantı yokken çıkış yapılamadığı söylenir", async () => {
  await openAccount();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  expect(await page.getByRole("alert").innerText()).toBe("Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await page.waitForURL(`${site.appUrl}/giris`);
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
