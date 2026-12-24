import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openPool } from "../../src/server/db/client.ts";
import { decorations, slidesSideways } from "./plain.ts";
import { openSite, type Site } from "./site.ts";

// İlk açılış (docs/parca-5c.md): yeni kişi rızadan başlar.

let site: Site;
let page: Page;
let appUrl: string;
let people = 0;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
const boxes = () => page.getByRole("checkbox");
const next = () => page.getByRole("button", { name: "Devam et", exact: true });
const path = () => new URL(page.url()).pathname;

/** Hiç hesabı olmayan biri Google ile girer. */
async function arrive() {
  await page.context().clearCookies();
  site.chooseInGoogle({ sub: `yeni-${++people}`, email: `yeni${people}@example.com` });
  await page.goto(`${appUrl}/giris`);
  await click("Google ile devam et");
  await heading("Başlamadan önce");
}
async function sql(query: string) {
  const db = openPool(site.databaseUrl, { max: 1 });
  await db.$client.query(query);
  await db.$client.end();
}

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await site.startServer();
});
beforeEach(() => page.setViewportSize({ width: 390, height: 844 }));
afterAll(() => site?.close());

test("rıza: kutular ayrı ve boştur, ikisi de işaretlenmeden ilerlenmez, metin okunup dönülür", async () => {
  await arrive();
  expect(await boxes().count()).toBe(2);
  for (const box of await boxes().all()) expect(await box.isChecked()).toBe(false);
  expect(await next().isDisabled()).toBe(true);
  // Metnin okunduğuna dair bir onay istenmez; ikisi ayrı beyandır.
  expect(await page.locator("main").innerText()).not.toMatch(/okudum|kabul ediyorum/i);
  expect(await decorations(page)).toEqual([]);
  expect(await page.getByRole("navigation").count()).toBe(0);

  await boxes().first().check();
  expect(await next().isDisabled()).toBe(true);
  await boxes().last().check();
  expect(await next().isDisabled()).toBe(false);
  await boxes().first().uncheck();
  expect(await next().isDisabled()).toBe(true);

  await page.getByRole("link", { name: /^Aydınlatma metni/ }).click();
  await heading("Gizlilik");
  await click("Geri");
  await heading("Başlamadan önce");

  // Rızasız hiçbir sayfa açılmaz.
  for (const closed of ["/", "/hafta", "/hedefler", "/gecmis"]) {
    await page.goto(`${appUrl}${closed}`);
    await heading("Başlamadan önce");
    expect(path()).toBe("/basla");
  }
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Bugün");
  // Bitmiş rıza sayfası geri tuşuyla da adresiyle de açılmaz.
  await page.goto(`${appUrl}/basla`);
  await heading("Bugün");
});

test("vazgeçen çıkar; rızası olmayan da verisini indirip hesabını silebilir", async () => {
  await arrive();
  await click("Vazgeç ve çık");
  await heading("Beslenme Takibi");
  await click("Google ile devam et");
  await heading("Başlamadan önce");
  await page.getByRole("link", { name: "Hesap’tan" }).click();
  await heading("Hesap");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Verilerimi indir/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await page.getByRole("button", { name: "Hesabı sil", exact: true }).waitFor();
});

test("metin değişince yeniden sorulur; açık duran sayfa da oraya gider", async () => {
  await arrive();
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Bugün");
  await sql("update consents set notice_version = '2025-01-01'");
  await page.getByRole("link", { name: "Hafta" }).click();
  await heading("Metin yenilendi");
  expect(await boxes().first().isChecked()).toBe(false);
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Bugün");
});

test("rıza yazılamazsa sayfa söyler, işaretler durur", async () => {
  await arrive();
  for (const box of await boxes().all()) await box.check();
  await page.context().setOffline(true);
  await next().click();
  expect(await page.getByRole("alert").innerText()).toContain("Sunucuya ulaşılamadı");
  await page.context().setOffline(false);
  await next().click();
  await heading("Bugün");
});

test("360 px'te kaymaz; dokunulan her satır en az 48 px'tir", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await arrive();
  expect(await slidesSideways(page)).toBe(false);
  for (const row of await page.locator("main label, main [href='/gizlilik'], main button").all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
