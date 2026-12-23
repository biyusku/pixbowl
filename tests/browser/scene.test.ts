import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { inkOf } from "./ink.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Sahne kartı (docs/parca-4b.md, ölçüt 15, 17, 18, 22): üstündeki yazı görselin en açık bölgesinde de okunur,
// görsel yüklenmese de okunur; kalori hedefinin altı, içi ve üstü ayırt edilir; beş haneli kalori sığar.

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const at = (day: string, hour = "12:00") => `${day}T${hour}:00+03:00`;
const free = (day: string, nutrients: Record<string, number>, name = "Deneme") =>
  ({ eaten_at: at(day), meal: "lunch", name, source: "label", confidence: "high", nutrients }) as never;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site.databaseUrl);
  await setTargets(claude.db, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-10" },
      { nutrient_key: "carbs", amount: 290, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "fat", amount: 80, type: "around", valid_from: "2026-12-10" },
    ],
  });
  await addSampleDay(claude, "2026-12-19");
  // Hedefin beş katı, beş haneli kalori, dört haneli makrolar; makroların ve kalorinin verisi eksik.
  await claude.addEntries(
    free("2026-12-18", { energy: 12000, protein: 1229, carbs: 2345, fat: 1111, fiber: 1000 }),
    free("2026-12-18", { energy: 345 }, "Makrosu bilinmeyen"),
    free("2026-12-18", { protein: 5 }, "Kalorisi bilinmeyen"),
  );
  // "Yaklaşılacak" kalori hedefi (2.400): altında, aralığın içinde, üstünde.
  await claude.addEntries(free("2026-12-17", { energy: 1000 }), free("2026-12-16", { energy: 2400 }), free("2026-12-15", { energy: 2700 }));
  // Hedefin geçerli olmadığı gün.
  await claude.addEntries(free("2026-12-05", { energy: 1500, protein: 60, carbs: 150, fat: 50, fiber: 20 }));
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

const card = () => page.getByRole("region", { name: "Günün özeti" });
const open = async (day: string) => {
  await page.goto(`${site.appUrl}/?gun=${day}`);
  await card().waitFor();
  await page.evaluate("document.fonts.ready");
};

// Son gün boş: davet de aynı kartta durur.
const EMPTY = "2026-12-25";
const DAYS = ["2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-05", EMPTY];

const ink = () => inkOf(page, "Günün özeti");
const unreadable = (least?: number) => ink().unreadable(least);

for (const width of [390, 360]) {
  test(`${width} px: kartın her yazısı görselin en açık bölgesinde de okunur`, async () => {
    await page.setViewportSize({ width, height: 844 });
    const failures: string[] = [];
    for (const day of DAYS) {
      await open(day);
      failures.push(...(await unreadable(day === EMPTY ? 4 : 6)).map((failure) => `${day}: ${failure}`));
    }
    expect(failures).toEqual([]);
  });
}

for (const width of [390, 360]) {
  test(`${width} px: resmin üstündeki koyuluğun dikey kenarı yoktur; güneşe uzanan sayıda resim eşit kararır`, async () => {
    await page.setViewportSize({ width, height: 844 });
    for (const day of DAYS) {
      await open(day);
      expect(await ink().shadeEdges(), day).toEqual([]);
    }
  });
}

test("360 px'te beş haneli kalori ve dört haneli makrolar sığar; sayfa ve kart taşmaz", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("2026-12-18");
  const text = (await card().textContent()) ?? "";
  expect(text).toContain("12.345");
  expect(text).toMatch(/Protein\s*en az\s*1.234/);
  expect(await ink().overflowing()).toEqual([]);
  expect(await page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")).toBe(true);
});

test("kalori hedefinin altı, aralığın içi ve üstü ayırt edilir; beş katı tamam görünmez ve kartı taşırmaz", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const energy = async (day: string) => {
    await open(day);
    const line = card().locator("p", { hasText: "2.400 kcal hedefin" });
    return {
      line: (await line.textContent()) ?? "",
      // İşaret yoksa beklenmez, boş liste döner.
      mark: await line.locator("[data-mark]").evaluateAll((marks) => marks.map((mark) => mark.getAttribute("data-mark"))),
      bar: await card().locator(":scope > div > [data-bar]").getAttribute("data-bar"),
    };
  };
  expect(await energy("2026-12-17")).toEqual({ line: "2.400 kcal hedefin %42’sieksik", mark: ["low"], bar: "içinde" });
  expect(await energy("2026-12-19")).toEqual({ line: "2.400 kcal hedefin %83’ü", mark: [], bar: "içinde" });
  expect(await energy("2026-12-16")).toEqual({ line: "2.400 kcal hedefin %100’ütamam", mark: ["met"], bar: "içinde" });
  // %113, 120'lik ölçeğin içinde: çubuk dolmaz, aralığın üstünde biter.
  expect(await energy("2026-12-15")).toEqual({ line: "2.400 kcal hedefin %113’üaşıldı", mark: ["over"], bar: "içinde" });
  const five = await energy("2026-12-18");
  expect(five).toMatchObject({ mark: ["over"], bar: "taşıyor" });
  expect(five.line).toContain("aşıldı");
  expect(await ink().overflowing()).toEqual([]);
});

test("hedef yokken ne hedef satırı ne çubuk vardır", async () => {
  await open("2026-12-05");
  expect(await card().textContent()).not.toMatch(/hedef|sınır|%/i);
  expect(await card().locator(":scope > div > [data-bar]").count()).toBe(0);
});

test("günün tahmin payı sayfada bir kez yazar; tahmin yoksa hiç yazmaz", async () => {
  const notes = () => page.locator("main").getByText(/Kalorinin .* tahmin/).allTextContents();
  await open("2026-12-19");
  expect(await notes()).toEqual(["Kalorinin %24’ü tahmin."]);
  expect(await card().textContent()).not.toContain("tahmin");
  await open("2026-12-16");
  expect(await notes()).toEqual([]);
});

test("kartın yüksekliği içeriği kadardır: dolu günde yaklaşık 200 px, boş günde daha büyük değil", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const height = async (day: string) => {
    await open(day);
    return (await card().boundingBox())!.height;
  };
  const full = await height("2026-12-19");
  expect(full).toBeGreaterThan(180);
  expect(full).toBeLessThan(210);
  expect(await height("2026-12-25")).toBeLessThanOrEqual(full);
});

test("görsel yüklenmezse yazılar gece zemininde okunur; görsel ekran okuyucuya okunmaz", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/sahne-aksam*.png", (route) => route.abort());
  await open("2026-12-19");
  expect(await card().locator("img[data-scene]").evaluate((image) => (image as unknown as { naturalWidth: number }).naturalWidth)).toBe(0);
  expect(await unreadable()).toEqual([]);
  await page.unroute("**/sahne-aksam*.png");
  await open("2026-12-19");
  expect(await card().locator("img[data-scene]").evaluate((image) => (image as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(0);
  expect(await card().getByRole("img").count()).toBe(0);
  expect(await card().locator("img[data-scene]").getAttribute("alt")).toBe("");
});

test("sahne kartında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
