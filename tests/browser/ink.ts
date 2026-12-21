import type { Page } from "playwright";
import { expect } from "vitest";
import { decodePng, type Pixels } from "./png.ts";

// Sahne kartının üstündeki yazı görselin en açık bölgesinde de okunuyor mu, koyuluğun kenarı görünüyor mu, içerik
// karta sığıyor mu. Üç sayfanın kartı da bununla ölçülür.

type Ink = { text: string; x: number; y: number; w: number; h: number; color: string; min: number };

/**
 * Kartın üstündeki her yazı satırı ve durum işareti: kutusu (karta göre), rengi ve gereken en az karşıtlık.
 * Büyük yazı (24 px, ya da kalın 18,66 px) ve işaretler 3:1, öteki yazı 4,5:1. Ekran okuyucuya ayrılan gizli
 * yazı ekranda yoktur, sayılmaz. Sayfada çalışır; sunucu tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
 */
const inksIn = (label: string) => `(() => {
  const card = document.querySelector("section[aria-label='${label}']");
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
const inkVisible = (label: string, visible: boolean) => `(() => {
  for (const element of document.querySelectorAll("section[aria-label='${label}'] *")) {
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

/** Adı `label` olan sahne kartının ölçümleri. */
export function inkOf(page: Page, label: string) {
  const card = () => page.getByRole("region", { name: label });

  /** Kartın yazılarını ölçer, gerekeni tutmayanları döner. `least`: kartta en az bu kadar yazı satırı vardır. */
  async function unreadable(least = 6): Promise<string[]> {
    const { width, inks } = await page.evaluate<{ width: number; inks: Ink[] }>(inksIn(label));
    expect(inks.length).toBeGreaterThanOrEqual(least);
    await page.evaluate(inkVisible(label, false));
    const pixels = decodePng(await card().screenshot({ animations: "disabled" }));
    await page.evaluate(inkVisible(label, true));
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

  /**
   * Resmin üstündeki koyuluğun dikey kenarı var mı? Resim bembeyaz yapılır, geriye yalnızca geçişler kalır; çubuğun
   * üstünde kalan her satırda koyuluk soldan sağa hiç artmamalı ve komşu sütunlar arasında sıçramamalı.
   */
  async function shadeEdges(): Promise<string[]> {
    await page.evaluate(inkVisible(label, false));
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
      const inside = [...section.querySelectorAll("p, strong, dl, dl *, button, button *, [data-bar]")].filter((element) => !element.closest(".sr-only"));
      return inside
        .filter((element) => element.getBoundingClientRect().right > right + 1 || (element.matches("dl > div, p, button") && element.scrollWidth > element.clientWidth + 1))
        .map((element) => element.outerHTML.slice(0, 120));
    });

  return { unreadable, shadeEdges, overflowing };
}
