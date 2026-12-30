import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { freeEntry } from "../services/helpers.ts";
import { claudeAt } from "./history-sample.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Bağlantı kopunca ve dönünce (docs/parca-4d.md, ölçüt 12).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const DAY = "2026-12-19";
const dialog = () => page.getByRole("dialog");
const stale = () => page.getByText("Tazelenemedi, görünen veri eski olabilir.");
const add = (name: string) => createEntries(claude.me, claudeAt(`${DAY}T20:00`), { entries: [freeEntry({ name })] });

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site);
});
afterAll(async () => {
  await claude?.close();
  await site?.close();
});

test.each([
  ["/app", "Ne yedin"],
  ["/app/week", "Haftanın özeti"],
  ["/app/targets", "Günlük hedefler"],
  ["/app/history", "Bugün"],
])("%s: bağlantı kopunca veri durur ve eski olabileceği yazar, dönünce kendiliğinden tazelenir", async (path, region) => {
  await add(`Önceki ${path}`);
  await page.goto(`${site.appUrl}${path}`);
  await page.getByRole("region", { name: region, exact: true }).waitFor();
  const before = await page.getByRole("region", { name: region, exact: true }).innerText();

  await page.context().setOffline(true);
  await stale().waitFor();
  expect(await page.getByRole("region", { name: region, exact: true }).innerText()).toBe(before);
  await add(`Bağlantısızken ${path}`);

  // Kullanıcı hiçbir şeye basmaz, sayfadan da ayrılmaz.
  await page.context().setOffline(false);
  await stale().waitFor({ state: "detached" });
  if (path === "/app" || path === "/app/history") await page.getByRole("button", { name: new RegExp(`^Bağlantısızken ${path}`) }).first().waitFor();
});

test("yarım kalan form bağlantı kopup dönünce kaybolmaz; aynı haliyle bir kez kaydedilir", async () => {
  await page.goto(`${site.appUrl}/app`);
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await dialog().getByText("Serbest kayıt", { exact: true }).click();
  await dialog().getByLabel("Ad", { exact: true }).fill("Yarım kalan çorba");
  await page.context().setOffline(true);
  await dialog().getByLabel("Kalori", { exact: false }).first().fill("210");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByText(/Yazdıkların duruyor/).waitFor();
  await page.context().setOffline(false);
  await stale().waitFor({ state: "detached" });
  expect(await dialog().getByLabel("Ad", { exact: true }).inputValue()).toBe("Yarım kalan çorba");
  expect(await dialog().getByLabel("Kalori", { exact: false }).first().inputValue()).toBe("210");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await page.getByText("Eklendi: Yarım kalan çorba").waitFor();
  expect((await listEntries(claude.me, { date_from: DAY, query: "yarım kalan" })).entries).toHaveLength(1);
});

test("yanıt yarıda kesilirse sayfa sessizce beklemez, ulaşılamadığını söyler", async () => {
  await page.route("**/api/summary?**", (route) => route.fulfill({ contentType: "application/json", body: '{"period":"day","nutr' }));
  await page.goto(`${site.appUrl}/app`);
  await page.getByRole("heading", { name: "Gün açılamadı" }).waitFor();
  await page.unroute("**/api/summary?**");
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
