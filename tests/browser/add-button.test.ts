import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { listEntries } from "../../src/server/services/entries.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Ekle düğmesi gezinmenin ortasındadır (docs/parca-4c.md, "Ekle düğmesi gezinmeye girer"; ölçüt 27 ve 32).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const add = () => page.getByRole("navigation", { name: "Sayfalar" }).getByRole("button", { name: "Ekle", exact: true });
const dialog = () => page.getByRole("dialog");
const list = () => page.getByRole("region", { name: "Ne yedin" });
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};
const addYogurt = async () => {
  await dialog().getByRole("button", { name: /Yoğurt/ }).click();
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await page.getByText("Eklendi: Yoğurt").waitFor();
  return (await listEntries(claude.me)).entries.find(({ name, created_by }) => name === "Yoğurt" && created_by === "manual")?.day;
};
const focused = () => page.evaluate<string | null>("document.activeElement?.getAttribute('aria-label')");

beforeAll(async () => {
  site = await openSite({ viewport: { width: 390, height: 844 } });
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site);
  await addSampleDay(claude, "2026-12-19");
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

// Örnek gün kalır, yalnızca testlerin siteden ekledikleri silinir.
beforeEach(async () => {
  await claude.me.db.$client.query("delete from entry_nutrients where entry_id in (select id from entries where created_by = 'manual'); delete from entries where created_by = 'manual'");
});

// 4c'nin 27. ölçütü ilk öğünün adını da istiyordu; araya giren su kartıyla (docs/parca-6c.md, örnek ekran) ilk ekran "Ne yedin" başlığında biter.
test("390 × 844 pikselde ilk ekranda özet, su, dört besin ve \"Ne yedin\" başlığı kaydırmadan görünür", async () => {
  await open("/app");
  await list().waitFor();
  await page.evaluate("document.fonts.ready");
  const nav = (await page.getByRole("navigation", { name: "Sayfalar" }).boundingBox())!;
  const attention = page.getByRole("region", { name: "Dikkat çekenler" }).getByRole("listitem");
  expect(await attention.count()).toBe(4);
  const parts = [
    page.getByRole("region", { name: "Günün özeti" }),
    page.getByRole("region", { name: "Su", exact: true }),
    attention.nth(3),
    list().getByRole("heading", { level: 2 }),
  ];
  for (const part of parts) {
    const box = (await part.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
  }
});

test("Ekle hiçbir satırın üstünü kapatmaz: gezinmenin içindedir, son satır gezinmenin üstünde biter", async () => {
  await open("/app");
  await list().waitFor();
  const nav = (await page.getByRole("navigation", { name: "Sayfalar" }).boundingBox())!;
  const button = (await add().boundingBox())!;
  expect(button.y).toBeGreaterThanOrEqual(nav.y);
  expect(button.y + button.height).toBeLessThanOrEqual(nav.y + nav.height);
  expect(button.x + button.width / 2).toBeCloseTo(195, 0);
  expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(48);

  await page.evaluate("scrollTo(0, document.documentElement.scrollHeight)");
  const last = (await list().getByRole("listitem").last().boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(nav.y);

  // Bildirim de gezinmenin üstünde durur; sayfa sonuna inince son satır onun da üstünde kalır.
  await add().click();
  await addYogurt();
  await page.evaluate("scrollTo(0, document.documentElement.scrollHeight)");
  const notice = (await page.getByRole("status").filter({ hasText: "Eklendi" }).boundingBox())!;
  const lastAgain = (await list().getByRole("listitem").last().boundingBox())!;
  expect(notice.y + notice.height).toBeLessThanOrEqual(nav.y);
  expect(lastAgain.y + lastAgain.height).toBeLessThanOrEqual(notice.y);
});

test("dünü gösteren sayfada düne ekler", async () => {
  await open("/app?day=2026-12-18");
  await add().click();
  expect(await addYogurt()).toBe("2026-12-18");
});

test("başka sayfadan bugünün penceresini açar; kapanınca odak Ekle'dedir", async () => {
  await open("/app/account");
  await add().click();
  await dialog().getByRole("button", { name: /Yoğurt/ }).waitFor();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/app");
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });
  expect(await focused()).toBe("Ekle");
  await add().click();
  expect(await addYogurt()).toBe("2026-12-19");
});

test("yenileme, geri ve ileri kapatılmış pencereyi yeniden açmaz", async () => {
  await open("/app/account");
  await add().click();
  await dialog().getByRole("button", { name: /Yoğurt/ }).waitFor();
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });
  const staysClosed = async () => {
    await list().waitFor();
    await page.waitForTimeout(200);
    expect(await dialog().count()).toBe(0);
  };
  await page.reload();
  await staysClosed();
  await page.goBack();
  await page.getByRole("heading", { name: "Hesap", level: 1 }).waitFor();
  await page.goForward();
  await staysClosed();
});

test("yüklenirken basılınca pencere hemen açılır, gün gelince içi dolar", async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/summary*", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${site.appUrl}/app?day=2026-12-18`);
  await add().click();
  await dialog().getByText("Yükleniyor…").waitFor();
  release();
  await dialog().getByRole("searchbox").waitFor();
  expect(await page.evaluate("document.activeElement?.type")).toBe("search");
  expect(await addYogurt()).toBe("2026-12-18");
  await page.unroute("**/api/summary*");
});

test("gün açılamadığında da yerindedir: pencere nedenini söyler, yeniden denenince eklenir", async () => {
  await page.route("**/api/summary*", (route) => route.abort());
  await page.goto(`${site.appUrl}/app?day=2026-12-18`);
  await page.getByRole("heading", { name: "Gün açılamadı" }).waitFor();
  await add().click();
  expect(await dialog().innerText()).toContain("Sunucuya ulaşılamadı.");
  await page.unroute("**/api/summary*");
  await dialog().getByRole("button", { name: "Yeniden dene" }).click();
  expect(await addYogurt()).toBe("2026-12-18");

  // Adresteki gün geçersizse eklenecek gün yoktur; bugünün penceresi açılır.
  await open("/app?day=2026-02-30");
  await page.getByRole("heading", { name: "Gün açılamadı" }).waitFor();
  await add().click();
  await dialog().getByRole("button", { name: /Yoğurt/ }).waitFor();
  expect(new URL(page.url()).search).toBe("");
});

test("ekle düğmesinde betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
