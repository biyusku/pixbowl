import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Görünüşün ölçülebilir kuralları (docs/tasarim.md, "Değişmeyen kurallar"): klavye odağı görünür,
// simgeden ibaret düğmenin adı vardır ve dokunma alanı en az 48 px'tir.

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
 * gösteriyor mu? Radyo düğmesi gizlidir; çerçeveyi onu saran kutucuk çizer. Sayfada çalışır; sunucu
 * tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
 */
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
    await page.getByRole("dialog").getByText("Serbest kayıt", { exact: true }).click();
    const free = await tabThrough(60);
    expect(free.missing).toEqual([]);
    await page.keyboard.press("Escape");
    await page.emulateMedia({ colorScheme: "light" });
  });
}

/** Görünen ve yazısı olmayan her düğme ve bağlantı: adı ve boyutu. */
const ICON_ONLY = `[...document.querySelectorAll("button, a, [role=button]")]
  .filter((element) => element.getClientRects().length > 0 && element.innerText.trim() === "")
  .map((element) => {
    const { width, height } = element.getBoundingClientRect();
    return { name: element.getAttribute("aria-label") ?? "", width, height };
  })`;

const iconOnly = () => page.evaluate<{ name: string; width: number; height: number }[]>(ICON_ONLY);

test("simgeden ibaret her düğmenin adı vardır ve 48 px'ten küçük değildir", async () => {
  const found = [];
  await open("/");
  found.push(...(await iconOnly()));
  await open("/?gun=2026-12-18");
  found.push(...(await iconOnly()));
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  found.push(...(await iconOnly()));
  await page.keyboard.press("Escape");

  expect(found.map(({ name }) => name)).toEqual(expect.arrayContaining(["Önceki gün", "Sonraki gün"]));
  expect(found.filter(({ name }) => name.trim() === "")).toEqual([]);
  expect(found.filter(({ width, height }) => width < 48 || height < 48)).toEqual([]);
});

test("bölüm başlığının etiketi sunucunun sayılarını söyler; ekran okuyucu önce başlığı okur", async () => {
  await open("/");
  const { entry_count, meals, nutrients } = getSummary(claude.db, { date: "2026-12-19" });
  const entries = page.getByRole("region", { name: "Ne yedin" });
  await expect(entries.getByText(`${entry_count} kayıt, ${meals.length} öğün`, { exact: true }).isVisible()).resolves.toBe(true);
  const all = page.getByRole("region", { name: "Bütün besinler" });
  expect(await all.getByText(`${nutrients.length} besinin hepsi`, { exact: true }).isVisible()).toBe(true);
  // Etiket görünüşte başlığın üstünde, kaynakta altındadır. Büyük harfe CSS çevirir, sayfanın dili tr: "KAYIT".
  const order = await entries.evaluate((section) => section.innerText.split("\n").filter(Boolean).slice(0, 2));
  expect(order).toEqual(["Ne yedin", `${entry_count} KAYIT, ${meals.length} ÖĞÜN`]);
});

test("etiketler kaynakta olağan yazılır, ekranda Türkçe büyük harfle görünür", async () => {
  await open("/");
  expect(await page.locator("html").getAttribute("lang")).toBe("tr");
  const scene = page.getByRole("region", { name: "Günün özeti" });
  // textContent kaynaktaki yazıdır, innerText ekranda görünen: büyütmeyi CSS yapar.
  const label = scene.locator("dt").filter({ hasText: /^Protein$/ });
  expect(await label.textContent()).toBe("Protein");
  expect(await label.evaluate((element) => element.innerText)).toBe("PROTEİN");
  const header = await page.locator("main header").evaluate((element) => element.innerText);
  expect(header).toContain("CUMARTESİ");
  const shown = await page.locator("main").evaluate((element) => element.innerText);
  expect(shown).not.toMatch(/PROTEIN|KAYİT|CUMARTESI\b/);
});

test("bütün besinler kapalı gelir, klavyeyle açılır ve gruplarıyla görünür", async () => {
  await open("/");
  const all = page.getByRole("region", { name: "Bütün besinler" });
  expect(await all.getByRole("listitem").count()).toBe(0);
  await all.locator("summary").focus();
  await page.keyboard.press("Enter");
  const { nutrients } = getSummary(claude.db, { date: "2026-12-19" });
  expect(await all.getByRole("listitem").count()).toBe(nutrients.length);
  expect(await all.getByRole("heading", { level: 3 }).allTextContents()).toEqual(["Kalori ve makrolar", "Vitamin", "Mineral", "Beyin", "Diğer"]);
});

test("öğünün kalorisi sunucunun öğün toplamıdır; kayıt satırları 48 px'ten alçak değildir", async () => {
  await open("/");
  const { meals } = getSummary(claude.db, { date: "2026-12-19" });
  const format = new Intl.NumberFormat("tr-TR");
  for (const { meal, energy } of meals) {
    const name = { breakfast: "Kahvaltı", lunch: "Öğle", dinner: "Akşam", snack: "Ara öğün", supplement: "Takviye" }[meal];
    const card = page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name, exact: true });
    expect(await card.textContent(), name).toContain(`${format.format(energy!)} kcal`);
  }
  const rows = await page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem").getByRole("button").all();
  for (const row of rows) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);

  // Küsuratlı kayıtlar: sunucu 100,4 + 100,4'ü 201 yapar; sitede toplansa satırlardan 200, ham değerlerden 200,8 çıkardı.
  for (const name of ["Ayran", "Simit yarımı"]) {
    claude.addEntries({ eaten_at: "2026-12-14T20:00:00+03:00", meal: "dinner", name, source: "label", confidence: "high", nutrients: { energy: 100.4 } } as never);
  }
  await open("/?gun=2026-12-14");
  const dinner = await page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name: "Akşam", exact: true }).textContent();
  expect(dinner).toMatch(/^Akşam\s*201 kcal/);
  expect(await page.getByRole("region", { name: "Günün özeti" }).textContent()).toContain("201");
});

test("öğün kutucukları 360 px'te de 48 px'ten küçük değildir; yalnızca seçilenin halkası vardır", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("/");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Muz/ }).click();
  const tiles = page.getByRole("dialog").locator("[data-tile]");
  expect(await tiles.count()).toBe(5);
  const looks = await tiles.evaluateAll((labels) =>
    labels.map((label) => {
      const tile = label.querySelector("span")!;
      const { width, height } = tile.getBoundingClientRect();
      return { width, height, checked: label.querySelector("input")!.checked, ring: tile.computedStyleMap().get("box-shadow")?.toString() !== "none" };
    }),
  );
  expect(looks.filter(({ width, height }) => width < 48 || height < 48)).toEqual([]);
  expect(looks.filter(({ checked }) => checked)).toHaveLength(1);
  expect(looks.every(({ checked, ring }) => checked === ring)).toBe(true);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
});

test("pencere açılınca odak içine girer, kapanınca açan düğmeye döner", async () => {
  await open("/");
  const inDialog = () => page.evaluate<boolean>("document.activeElement?.closest('dialog') !== null");
  const focused = () =>
    page.evaluate<string>("document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.innerText ?? ''");

  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  expect(await inDialog()).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  expect(await focused()).toBe("Ekle");

  const row = page.getByRole("region", { name: "Ne yedin" }).getByRole("button", { name: /Soslu makarna/ });
  await row.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor();
  expect(await inDialog()).toBe(true);
  // Tab pencerenin dışına çıkmaz.
  for (let step = 0; step < 40; step++) await page.keyboard.press("Tab");
  expect(await inDialog()).toBe(true);
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  expect(await focused()).toContain("Soslu makarna");
});

/** Sayfa yatay kayıyor mu? 360 px'te hiçbir sayfa ve durumda kaymamalı. */
const overflows = () => page.evaluate<boolean>("document.documentElement.scrollWidth > document.documentElement.clientWidth");

test("başlık 360 px'te en uzun gün adıyla da taşmaz; gün düğmeleri adın yanında kalır", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  // Cumartesi, Pazartesi, Çarşamba, Perşembe: en geniş dört ad. Bugün 19 Aralık, 17'si artık "Dün" değil.
  for (const [day, name] of [["2026-12-12", "Cumartesi"], ["2026-12-14", "Pazartesi"], ["2026-12-16", "Çarşamba"], ["2026-12-17", "Perşembe"]]) {
    await open(`/?gun=${day}`);
    const heading = page.getByRole("heading", { level: 1, name, exact: true });
    const previous = page.getByRole("link", { name: "Önceki gün" });
    const [title, button] = [await heading.boundingBox(), await previous.boundingBox()];
    expect(await overflows(), name).toBe(false);
    // Ad tek satırdadır (harf harf bölünmemiştir) ve düğmeler onun sağında, aynı sıradadır.
    expect(title!.height, name).toBeLessThan(48);
    expect(button!.x, name).toBeGreaterThan(title!.x + title!.width);
    expect(button!.y, name).toBeLessThan(title!.y + title!.height + 48);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test("gezinme beş simgeye kadar 360 px'te bozulmadan büyür", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("/");
  const nav = page.getByRole("navigation", { name: "Sayfalar" });
  expect(await nav.getByRole("link").count()).toBe(2);
  expect(await nav.getByRole("link", { name: "Bugün" }).getAttribute("aria-current")).toBe("page");
  // 4c ve 4d'de gelecek üç sayfanın yerine var olan simgenin kopyaları konur.
  const fits = await nav.evaluate((element) => {
    const row = element.querySelector("a")!.parentElement!;
    for (let copy = 0; copy < 3; copy++) row.append(row.querySelector("a")!.cloneNode(true));
    const links = [...row.querySelectorAll("a")].map((link) => link.getBoundingClientRect());
    return {
      count: links.length,
      small: links.filter(({ width, height }) => width < 48 || height < 48).length,
      overlapping: links.slice(1).filter((link, index) => link.left < links[index]!.right).length,
      overflow: element.ownerDocument.documentElement.scrollWidth > element.ownerDocument.documentElement.clientWidth || row.scrollWidth > row.clientWidth,
    };
  });
  expect(fits).toEqual({ count: 5, small: 0, overlapping: 0, overflow: false });
  await page.setViewportSize({ width: 390, height: 844 });
});

test("hiçbir sayfa başka bir kökene istek atmaz; yazı tipleri sitenin kendisinden gelir", async () => {
  const urls: string[] = [];
  const listen = (request: { url: () => string }) => urls.push(request.url());
  page.on("request", listen);
  await open("/");
  await page.evaluate("document.fonts.ready");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Muz/ }).click();
  await page.keyboard.press("Escape");
  await open("/hesap");
  for (const path of ["/giris", "/kurulum", "/hata"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("h1").first().waitFor();
    await page.evaluate("document.fonts.ready");
  }
  page.off("request", listen);

  const origin = new URL(site.appUrl).origin;
  expect(urls.filter((url) => !url.startsWith("data:") && new URL(url).origin !== origin)).toEqual([]);
  const fonts = urls.filter((url) => url.endsWith(".woff2")).map((url) => new URL(url).pathname);
  expect(fonts.some((path) => path.includes("archivo"))).toBe(true);
  expect(fonts.some((path) => path.includes("jetbrains-mono"))).toBe(true);
});
