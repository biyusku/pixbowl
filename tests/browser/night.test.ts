import { afterAll, beforeAll, expect, test } from "vitest";
import { listEntries } from "../../src/server/services/entries.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Sunucuda İstanbul'da 19 Aralık 03:30: gün 04:00'te başladığı için hâlâ 18 Aralık. Tarayıcı başka bir
// saat diliminde ve saati bir hafta ileri.
let site: Site;
let claude: ReturnType<typeof asClaude>;

beforeAll(async () => {
  site = await openSite({ timezoneId: "Pacific/Auckland" });
  await site.page.clock.install({ time: new Date("2026-12-26T09:00:00Z") });
  await site.start({ clock: "2026-12-19T00:30:00Z" });
  claude = asClaude(site.databaseUrl);
  await claude.addFoods({ name: "Yoğurt", source: "label", default_portion_g: 100, nutrients_per_100g: { energy: 60 } });
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

test("gece 03:30'da sayfa önceki günü gösterir, eklenen kayıt o güne ve sunucunun saatiyle yazılır", async () => {
  const { page } = site;
  await page.getByText("18 Aralık Cuma").waitFor();
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yoğurt/ }).click();
  expect(await page.getByRole("radio", { name: "Ara öğün" }).isChecked()).toBe(true);
  await page.getByRole("button", { name: "Kaydet" }).click();
  const entry = page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name: "Yoğurt" });
  await entry.waitFor();
  await entry.getByRole("button").click();
  expect(await page.getByRole("dialog").getByLabel("Saat", { exact: true }).inputValue()).toMatch(/^03:3\d$/);
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();
  const [saved] = (await listEntries(claude.me)).entries;
  expect(saved?.day).toBe("2026-12-18");
  expect(saved?.eaten_at).toMatch(/^2026-12-19T00:3\d:/);
});

test("sayfa açıkken 04:00 geçilirse kayıt yeni güne yazılır, sayfa da oraya geçer", async () => {
  const { page } = site;
  await site.stopServer();
  await site.startServer({ clock: "2026-12-19T01:00:30Z" });
  // Sayfa henüz tazelenmedi, eski günü gösteriyor; telefonun saati yarım saat ilerledi.
  await page.clock.fastForward("30:30");
  expect(await page.locator("main header").textContent()).toContain("18 Aralık Cuma");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yoğurt/ }).click();
  await page.getByRole("button", { name: "Kaydet" }).click();
  await page.getByText("19 Aralık Cumartesi").first().waitFor();
  expect((await listEntries(claude.me)).entries.map(({ day }) => day)).toEqual(["2026-12-19", "2026-12-18"]);
  await expect.poll(() => page.getByRole("region", { name: "Günün özeti" }).textContent()).toContain("60");
  expect(site.pageErrors).toEqual([]);
});
