import type { Page } from "playwright";

/**
 * docs/tasarim.md, "Yapma": sayfada tümü büyük harfli, harfleri açılmış ya da eş aralıklı yazı, orta noktayla
 * dizilmiş bilgi, başlığın yanında ya da üstünde küçük etiket. Harfi harfine kopyalanacak metin (`code`) ayrıdır.
 * Bulduklarını döner. Sayfada çalışır; sunucu tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
 */
const DECORATIONS = `(() => {
  const found = [];
  const shown = (element) => element.getClientRects().length > 0 && !element.closest(".sr-only");
  const walker = document.createTreeWalker(document.getElementById("root"), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    const element = walker.currentNode.parentElement;
    if (!text || !shown(element) || element.closest("code")) continue;
    const style = getComputedStyle(element);
    if (style.textTransform !== "none") found.push("büyütülmüş: " + text);
    if (parseFloat(style.letterSpacing) > 0) found.push("harfleri açık: " + text);
    if (/^\\W*(ui-monospace|monospace)|mono/i.test(style.fontFamily)) found.push("eş aralıklı: " + text);
    if (text.includes("·")) found.push("orta nokta: " + text);
    if (/\\p{Lu}{4,}/u.test(text)) found.push("büyük harfli: " + text);
  }
  for (const heading of document.querySelectorAll("h1, h2")) {
    if (!shown(heading)) continue;
    // Başlığın kendisi ya da yalnız başına durduğu sarmalayıcı: önünde yazı olmaz, yanında yalnızca düğme olur.
    for (let node = heading; node && !node.matches("section, main, dialog"); node = node.parentElement) {
      const before = node.previousElementSibling;
      if (before && !before.matches("dialog") && shown(before) && before.innerText.trim()) found.push("başlığın üstünde: " + before.innerText.trim());
    }
    const after = heading.nextElementSibling;
    if (after && after.matches("p, span") && heading.tagName === "H2") found.push("başlığın yanında: " + after.innerText.trim());
  }
  return found;
})()`;

export const decorations = (page: Page) => page.evaluate<string[]>(DECORATIONS);

/**
 * Klavyeyle gezen kişinin sıradaki durakları: Tab'a `count` kez basar. Her durak okunur bir ad taşımalı, 48 px'ten alçak
 * olmamalı ve odakta olduğu görünmelidir; olmayanı adının yanında söyler.
 */
export async function tabStops(page: Page, count: number): Promise<string[]> {
  const stops: string[] = [];
  for (let index = 0; index < count; index++) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate<string>(`(() => {
        const element = document.activeElement;
        const { outlineStyle, outlineWidth } = getComputedStyle(element);
        const name = element.getAttribute("aria-label") ?? element.innerText.trim();
        const low = element.getBoundingClientRect().height < 48 ? " (alçak)" : "";
        return name + low + (outlineStyle === "none" || parseFloat(outlineWidth) < 2 ? " (odağı görünmüyor)" : "");
      })()`),
    );
  }
  return stops;
}

/** Sayfa ya da açık pencere yatay kayıyor mu? */
export const slidesSideways = (page: Page) =>
  page.evaluate<boolean>(`[document.documentElement, ...document.querySelectorAll("dialog[open]")].some((box) => box.scrollWidth > box.clientWidth)`);
