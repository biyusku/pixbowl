import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { decodePng, type Pixels } from "./png.ts";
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
  claude = asClaude(site.databasePath);
  setTargets(claude.db, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-10" },
      { nutrient_key: "carbs", amount: 290, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "fat", amount: 80, type: "around", valid_from: "2026-12-10" },
    ],
  });
  addSampleDay(claude, "2026-12-19");
  // Hedefin beş katı, beş haneli kalori, dört haneli makrolar; makroların ve kalorinin verisi eksik.
  claude.addEntries(
    free("2026-12-18", { energy: 12000, protein: 1229, carbs: 2345, fat: 1111, fiber: 1000 }),
    free("2026-12-18", { energy: 345 }, "Makrosu bilinmeyen"),
    free("2026-12-18", { protein: 5 }, "Kalorisi bilinmeyen"),
  );
  // "Yaklaşılacak" kalori hedefi (2.400): altında, aralığın içinde, üstünde.
  claude.addEntries(free("2026-12-17", { energy: 1000 }), free("2026-12-16", { energy: 2400 }), free("2026-12-15", { energy: 2700 }));
  // Hedefin geçerli olmadığı gün.
  claude.addEntries(free("2026-12-05", { energy: 1500, protein: 60, carbs: 150, fat: 50, fiber: 20 }));
});

afterAll(async () => {
  claude?.close();
  await site?.close();
});

const card = () => page.getByRole("region", { name: "Günün özeti" });
const open = async (day: string) => {
  await page.goto(`${site.appUrl}/?gun=${day}`);
  await card().waitFor();
  await page.evaluate("document.fonts.ready");
};

type Ink = { text: string; x: number; y: number; w: number; h: number; color: string; min: number };

/**
 * Kartın üstündeki her yazı satırı ve durum işareti: kutusu (karta göre), rengi ve gereken en az karşıtlık.
 * Büyük yazı (24 px, ya da kalın 18,66 px) ve işaretler 3:1, öteki yazı 4,5:1. Ekran okuyucuya ayrılan gizli
 * yazı ekranda yoktur, sayılmaz. Sayfada çalışır; sunucu tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
 */
const INKS = `(() => {
  const card = document.querySelector("section[aria-label='Günün özeti']");
  const box = card.getBoundingClientRect();
  const inks = [];
  const add = (text, rect, color, min) =>
    inks.push({ text, x: rect.left - box.left, y: rect.top - box.top, w: rect.width, h: rect.height, color, min });
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!node.textContent.trim() || element.closest(".sr-only")) continue;
    const style = getComputedStyle(element);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && parseFloat(style.fontWeight) >= 700);
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) add(node.textContent.trim(), rect, style.color, large ? 3 : 4.5);
  }
  for (const mark of card.querySelectorAll("[data-mark], [data-at-least]")) {
    const style = getComputedStyle(mark);
    add(mark.dataset.mark ?? "en az", mark.getBoundingClientRect(), mark.dataset.mark ? style.fill : style.color, 3);
  }
  return { width: box.width, inks };
})()`;

/**
 * Yazıyı ve işaretleri saklar ya da geri getirir: geriye yalnızca arkalarındaki görsel ve geçiş
 * kalır. Sayfanın içerik güvenliği politikası satır içi <style>'a izin vermez; öğelerin kendi stili değiştirilir.
 */
const inkVisible = (visible: boolean) => `(() => {
  for (const element of document.querySelectorAll("section[aria-label='Günün özeti'] *")) {
    for (const property of ["color", "text-shadow", "visibility"]) element.style.removeProperty(property);
    if (${visible}) continue;
    element.style.setProperty("color", "transparent", "important");
    element.style.setProperty("text-shadow", "none", "important");
    if (element.matches("[data-mark]")) element.style.setProperty("visibility", "hidden", "important");
  }
})()`;

const linear = (channel: number) => {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = (r: number, g: number, b: number) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

function parseColor(css: string): number {
  const match = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`Renk okunamadı: ${css}`);
  return luminance(+match[1]!, +match[2]!, +match[3]!);
}

/** Her pikselin bağıl parlaklığının toplam tablosu: bir pencerenin ortalaması dört okumayla bulunur. */
function summedLuminance({ width, height, channels, data }: Pixels): Float64Array {
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const value = luminance(data[i]!, data[i + 1]!, data[i + 2]!);
      sums[(y + 1) * (width + 1) + x + 1] = value + sums[y * (width + 1) + x + 1]! + sums[(y + 1) * (width + 1) + x]! - sums[y * (width + 1) + x]!;
    }
  }
  return sums;
}

/**
 * Yazının kutusundaki en açık ve en koyu bölge. "Bölge", yazının x yüksekliği kadar (boyunun yarısı) bir karedir:
 * bir harfin gövdesinin oturduğu alan. Tek pikselin değil bölgenin parlaklığı alınır; resimdeki yıldızlar
 * yazıdan küçük noktalardır, güneşin ve göğün açık yeri ise bölgeyi doldurur ve ölçülür.
 */
function extremes(pixels: Pixels, sums: Float64Array, scale: number, ink: Ink) {
  const side = Math.max(2, Math.round((ink.h / 2) * scale));
  const [x0, y0] = [Math.max(0, Math.floor(ink.x * scale)), Math.max(0, Math.floor(ink.y * scale))];
  const x1 = Math.min(pixels.width, Math.ceil((ink.x + ink.w) * scale));
  const y1 = Math.min(pixels.height, Math.ceil((ink.y + ink.h) * scale));
  const row = pixels.width + 1;
  let [lightest, darkest] = [0, 1];
  const step = Math.max(1, side >> 1);
  for (let y = y0; y + side <= Math.max(y1, y0 + side); y += step) {
    for (let x = x0; x + side <= Math.max(x1, x0 + side); x += step) {
      const [right, bottom] = [Math.min(x + side, pixels.width), Math.min(y + side, pixels.height)];
      const area = (right - x) * (bottom - y);
      const mean = (sums[bottom * row + right]! - sums[y * row + right]! - sums[bottom * row + x]! + sums[y * row + x]!) / area;
      lightest = Math.max(lightest, mean);
      darkest = Math.min(darkest, mean);
    }
  }
  return { lightest, darkest };
}

/** Kartın yazılarını ölçer, gerekeni tutmayanları döner. `least`: kartta en az bu kadar yazı satırı vardır. */
async function unreadable(least = 6): Promise<string[]> {
  const { width, inks } = await page.evaluate<{ width: number; inks: Ink[] }>(INKS);
  expect(inks.length).toBeGreaterThanOrEqual(least);
  await page.evaluate(inkVisible(false));
  const pixels = decodePng(await card().screenshot({ animations: "disabled" }));
  await page.evaluate(inkVisible(true));
  const sums = summedLuminance(pixels);
  const scale = pixels.width / width;
  const failures: string[] = [];
  for (const ink of inks) {
    const text = parseColor(ink.color);
    const { lightest, darkest } = extremes(pixels, sums, scale, ink);
    const ratio = Math.min(...[lightest, darkest].map((bg) => (Math.max(text, bg) + 0.05) / (Math.min(text, bg) + 0.05)));
    if (ratio < ink.min) failures.push(`"${ink.text}" ${ratio.toFixed(2)}:1 < ${ink.min}:1`);
  }
  return failures;
}

// Son gün boş: davet de aynı kartta durur.
const EMPTY = "2026-12-25";
const DAYS = ["2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-05", EMPTY];

/**
 * Resmin üstündeki koyuluğun dikey kenarı var mı? Resim bembeyaz yapılır, geriye yalnızca geçişler kalır; çubuğun
 * üstünde kalan her satırda koyuluk soldan sağa hiç artmamalı ve komşu sütunlar arasında sıçramamalı.
 */
async function shadeEdges(): Promise<string[]> {
  await page.evaluate(inkVisible(false));
  // Yuvarlak köşeler ve düğme ölçüme girmesin.
  await card().evaluate((section) => {
    for (const element of section.querySelectorAll("img[data-scene]")) (element as unknown as { style: { filter: string } }).style.filter = "brightness(0) invert(1)";
  });
  const { width, height, channels, data } = decodePng(await card().screenshot({ animations: "disabled" }));
  const level = (x: number, y: number) => luminance(data[(y * width + x) * channels]!, data[(y * width + x) * channels + 1]!, data[(y * width + x) * channels + 2]!);
  const edges: string[] = [];
  const step = Math.round(width / 90);
  for (const row of [0.12, 0.25, 0.4]) {
    const y = Math.round(height * row);
    for (let x = 20; x + step < width - 20; x += step) {
      const change = level(x + step, y) - level(x, y);
      if (change < -0.004 || change > 0.09) edges.push(`${Math.round((x / width) * 100)}% ${change.toFixed(3)}`);
    }
  }
  return edges;
}

/** Kartın iç kenarını aşan ya da kendi kutusuna sığmayan öğeler. Resim bilerek karttan geniştir, sayılmaz. */
const overflowing = () =>
  card().evaluate((section) => {
    const right = section.getBoundingClientRect().right - 18;
    const inside = [...section.querySelectorAll("p, strong, dl, dl *, [data-bar]")].filter((element) => !element.closest(".sr-only"));
    return inside
      .filter((element) => element.getBoundingClientRect().right > right + 1 || (element.matches("dl > div, p") && element.scrollWidth > element.clientWidth + 1))
      .map((element) => element.outerHTML.slice(0, 120));
  });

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
      expect(await shadeEdges(), day).toEqual([]);
    }
  });
}

test("360 px'te beş haneli kalori ve dört haneli makrolar sığar; sayfa ve kart taşmaz", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("2026-12-18");
  const text = (await card().textContent()) ?? "";
  expect(text).toContain("12.345");
  expect(text).toMatch(/Protein\s*en az\s*1.234/);
  expect(await overflowing()).toEqual([]);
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
  expect(await overflowing()).toEqual([]);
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
