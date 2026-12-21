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
 * Yazıyı ve işaretleri saklar ya da geri getirir: geriye yalnızca arkalarındaki görsel, geçiş ve kutucuk zemini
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

/** Kartın yazılarını ölçer, gerekeni tutmayanları döner. */
async function unreadable(): Promise<string[]> {
  const { width, inks } = await page.evaluate<{ width: number; inks: Ink[] }>(INKS);
  expect(inks.length).toBeGreaterThan(5);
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
const DAYS = ["2026-12-19", "2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-05", "2026-12-25"];

for (const width of [390, 360]) {
  test(`${width} px: kartın her yazısı görselin en açık bölgesinde de okunur`, async () => {
    await page.setViewportSize({ width, height: 844 });
    const failures: string[] = [];
    for (const day of DAYS) {
      await open(day);
      failures.push(...(await unreadable()).map((failure) => `${day}: ${failure}`));
    }
    expect(failures).toEqual([]);
  });
}

test("360 px'te beş haneli kalori ve dört haneli makrolar sığar; sayfa ve kart taşmaz", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("2026-12-18");
  const text = (await card().textContent()) ?? "";
  expect(text).toContain("12.345");
  expect(text).toMatch(/Protein\s*en az\s*1.234/);
  const fits = await card().evaluate((section) => {
    const all = [section, ...section.querySelectorAll("dl > div, strong")];
    return all.every((element) => element.scrollWidth <= element.clientWidth + 1);
  });
  expect(fits).toBe(true);
  expect(await page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")).toBe(true);
});

test("kalori hedefinin altı, aralığın içi ve üstü ayırt edilir; beş katı tamam görünmez ve kartı taşırmaz", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const energy = async (day: string) => {
    await open(day);
    const line = card().locator("p", { hasText: "Hedef 2.400 kcal" });
    return {
      line: (await line.textContent()) ?? "",
      // İşaret yoksa beklenmez, boş liste döner.
      mark: await line.locator("[data-mark]").evaluateAll((marks) => marks.map((mark) => mark.getAttribute("data-mark"))),
      bar: await card().locator(":scope > div > [data-bar]").getAttribute("data-bar"),
    };
  };
  expect(await energy("2026-12-17")).toEqual({ line: "Hedef 2.400 kcal, %42eksik", mark: ["low"], bar: "içinde" });
  expect(await energy("2026-12-19")).toEqual({ line: "Hedef 2.400 kcal, %83", mark: [], bar: "içinde" });
  expect(await energy("2026-12-16")).toEqual({ line: "Hedef 2.400 kcal, %100tamam", mark: ["met"], bar: "içinde" });
  // %113, 120'lik ölçeğin içinde: çubuk dolmaz, aralığın üstünde biter.
  expect(await energy("2026-12-15")).toEqual({ line: "Hedef 2.400 kcal, %113aşıldı", mark: ["over"], bar: "içinde" });
  const five = await energy("2026-12-18");
  expect(five).toMatchObject({ mark: ["over"], bar: "taşıyor" });
  expect(five.line).toContain("aşıldı");
  expect(await card().evaluate((section) => section.scrollWidth <= section.clientWidth)).toBe(true);
});

test("hedef yokken ne hedef satırı ne çubuk vardır", async () => {
  await open("2026-12-05");
  expect(await card().textContent()).not.toMatch(/Hedef|Sınır|%/);
  expect(await card().locator(":scope > div > [data-bar]").count()).toBe(0);
});

test("tahmin payı hap içinde yazılır, ekran okuyucu ne olduğunu duyar", async () => {
  await open("2026-12-19");
  expect(await card().textContent()).toMatch(/^\s*kalorinin %24 kadarı tahmin/);
  await open("2026-12-16");
  expect(await card().textContent()).not.toContain("tahmin");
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
