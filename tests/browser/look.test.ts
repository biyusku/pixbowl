import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Görünüşün ölçülebilir kuralları (docs/tasarim.md, "Değişmeyen kurallar"): klavye odağı görünür.

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site.databasePath);
  addSampleDay(claude, "2026-12-19");
});

afterAll(async () => {
  claude?.close();
  await site?.close();
});

const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};

/**
 * Odaktaki öğe ya da onu saran iki üst öğeden biri mürekkep renginde en az 2 px'lik çerçeve ya da kenar
 * gösteriyor mu? Radyo düğmesi gizlidir; çerçeveyi onu saran kutucuk çizer.
 */
// Sayfada çalışır; sunucu tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
const FOCUS_RING = `(() => {
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  const ink = getComputedStyle(document.body).color;
  const shows = (element) => {
    const style = getComputedStyle(element);
    const outline = style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 && style.outlineColor === ink;
    const border = parseFloat(style.borderTopWidth) >= 2 && style.borderTopColor === ink;
    return outline || border;
  };
  const key = active.outerHTML;
  const name = active.tagName + " " + (active.getAttribute("aria-label") ?? active.textContent.slice(0, 40));
  let element = active;
  for (let depth = 0; element && depth < 3; depth++, element = element.parentElement) {
    if (shows(element)) return { key, element: name, visible: true };
  }
  return { key, element: name, visible: false };
})()`;

const focusRing = () => page.evaluate<{ key: string; element: string; visible: boolean } | null>(FOCUS_RING);

async function tabThrough(limit: number) {
  const missing: string[] = [];
  const seen = new Set<string>();
  for (let step = 0; step < limit; step++) {
    await page.keyboard.press("Tab");
    const ring = await focusRing();
    if (!ring) continue;
    if (seen.has(ring.key)) break;
    seen.add(ring.key);
    if (!ring.visible) missing.push(ring.element);
  }
  return { missing, count: seen.size };
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`klavye odağı her öğede görünür: ${colorScheme === "light" ? "açık" : "koyu"} tema`, async () => {
    await page.emulateMedia({ colorScheme });
    await open("/");
    const day = await tabThrough(80);
    expect(day.missing).toEqual([]);
    expect(day.count).toBeGreaterThan(5);

    await page.getByRole("button", { name: "Ekle", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Muz/ }).click();
    const form = await tabThrough(30);
    expect(form.missing).toEqual([]);
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "Ekle", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Kütüphanede yok, kendim yazacağım" }).click();
    const free = await tabThrough(60);
    expect(free.missing).toEqual([]);
    await page.keyboard.press("Escape");
    await page.emulateMedia({ colorScheme: "light" });
  });
}
