import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { decorations } from "./plain.ts";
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
  claude = asClaude(site);
  await addSampleDay(claude, "2026-12-19");
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

/** Geçmiş'in satırlarından biri; örnek günün kayıtları oradadır. */
const changeRow = () => page.locator("main").getByRole("button", { name: /^Soslu makarna/ });
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};

/**
 * Odaktaki öğe ya da onu saran iki üst öğeden biri mürekkep renginde en az 2 px'lik çerçeve ya da kenar
 * gösteriyor mu? Gece zeminli sahne kartında çerçeve kartın yazı rengindedir. Radyo düğmesi gizlidir; çerçeveyi onu saran kutucuk çizer. Sayfada çalışır; sunucu
 * tsconfig'inde DOM tipleri olmadığı için metin olarak verilir.
 */
const FOCUS_RING = `(() => {
  const active = document.activeElement;
  if (!active || active === document.body) return null;
  const ink = getComputedStyle(active.closest("section:has(> img[data-scene])") ?? document.body).color;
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
    await open("/app");
    const day = await tabThrough(80);
    expect(day.missing).toEqual([]);
    expect(day.count).toBeGreaterThan(5);
    // Boş günün sahne kartında düğme var.
    await open("/app?day=2026-12-18");
    expect((await tabThrough(30)).missing).toEqual([]);
    await open("/app");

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

    await open("/app/week");
    const week = await tabThrough(60);
    expect(week.missing).toEqual([]);
    expect(week.count).toBeGreaterThan(11);

    await open("/app/targets");
    const targets = await tabThrough(60);
    expect(targets.missing).toEqual([]);
    expect(targets.count).toBeGreaterThan(24);
    await page.getByRole("button", { name: /^Sodyum/ }).click();
    expect((await tabThrough(30)).missing).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Profil / }).click();
    expect((await tabThrough(40)).missing).toEqual([]);
    await page.keyboard.press("Escape");
    await open("/app/history");
    await changeRow().waitFor();
    const past = await tabThrough(30);
    expect(past.missing).toEqual([]);
    expect(past.count).toBeGreaterThan(10);
    await changeRow().click();
    expect((await tabThrough(10)).missing).toEqual([]);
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
  await open("/app");
  found.push(...(await iconOnly()));
  await open("/app?day=2026-12-18");
  found.push(...(await iconOnly()));
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  found.push(...(await iconOnly()));
  await page.keyboard.press("Escape");
  await open("/app/history");
  await changeRow().waitFor();
  found.push(...(await iconOnly()));

  expect(found.map(({ name }) => name)).toEqual(expect.arrayContaining(["Önceki gün", "Sonraki gün", "Hesap’a dön"]));
  expect(found.filter(({ name }) => name.trim() === "")).toEqual([]);
  expect(found.filter(({ width, height }) => width < 48 || height < 48)).toEqual([]);
});

test("hiçbir sayfada ve pencerede etiket, sayaç, büyük harfli ya da eş aralıklı yazı yoktur", async () => {
  const found: Record<string, string[]> = {};
  const look = async (name: string) => {
    expect(await page.evaluate<number>("document.querySelectorAll('h1, h2').length"), name).toBeGreaterThan(0);
    found[name] = await decorations(page);
  };
  await open("/app");
  await look("Bugün");
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  await look("Tüm besinler");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yoğurt/ }).waitFor();
  await look("ekleme listesi");
  await page.getByRole("dialog").getByRole("button", { name: /Yoğurt/ }).click();
  await look("miktar");
  await page.getByRole("dialog").getByText("Serbest kayıt", { exact: true }).click();
  await page.getByRole("dialog").getByText("Öteki besinler").click();
  await look("serbest kayıt");
  await page.keyboard.press("Escape");
  await page.getByRole("region", { name: "Ne yedin" }).getByRole("button", { name: /Soslu makarna/ }).click();
  await look("düzeltme");
  await page.keyboard.press("Escape");
  await open("/app?day=2026-12-25");
  await look("boş gün");
  await open("/app/week");
  await look("Hafta");
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  await page.getByRole("button", { name: /^Sodyum,/ }).click();
  await look("Hafta, tüm besinler");
  await open("/app/week?day=2026-12-01");
  await look("boş hafta");
  await open("/app/targets");
  await look("Hedefler");
  await page.getByRole("button", { name: /^Sodyum/ }).click();
  await look("hedef penceresi");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Profil / }).click();
  await look("profil penceresi");
  await updateProfile(claude.me, { actor: "claude" }, { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "lose" });
  await open("/app/targets");
  await page.getByRole("button", { name: /^Profiline göre öneri/ }).click();
  await look("öneri penceresi");
  await open("/app/history");
  await changeRow().click();
  await look("değişikliğin ayrıntısı");
  await page.keyboard.press("Escape");
  await look("Geçmiş");
  for (const path of ["/app/account", "/app/error?error=access_denied", "/app/login", "/app/login?sig=x", "/app/signup", "/app/signup?sig=x", "/app/reset-password", "/privacy"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("h1").first().waitFor();
    await look(path);
  }
  expect(found).toEqual(Object.fromEntries(Object.keys(found).map((name) => [name, []])));
});

test("öğünün kalorisi sunucunun öğün toplamıdır; kayıt satırları 48 px'ten alçak değildir", async () => {
  await open("/app");
  const { meals } = await getSummary(claude.me, { date: "2026-12-19" });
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
    await claude.addEntries({ eaten_at: "2026-12-14T20:00:00+03:00", meal: "dinner", name, source: "label", confidence: "high", nutrients: { energy: 100.4 } } as never);
  }
  await open("/app?day=2026-12-14");
  const dinner = await page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name: "Akşam", exact: true }).textContent();
  expect(dinner).toMatch(/^Akşam\s*201 kcal/);
  expect(await page.getByRole("region", { name: "Günün özeti" }).textContent()).toContain("201");
});

test("öğün kutucukları 360 px'te de 48 px'ten küçük değildir; yalnızca seçilenin halkası vardır", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("/app");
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
  await open("/app");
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
    await open(`/app?day=${day}`);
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

test("beş yerli gezinme 360 px'te sığar; Ekle ortadadır", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open("/app");
  const nav = page.getByRole("navigation", { name: "Sayfalar" });
  const names = await nav.locator("a, button").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
  expect(names).toEqual(["Bugün", "Hafta", "Ekle", "Hedefler", "Hesap"]);
  expect(await nav.getByRole("link", { name: "Bugün" }).getAttribute("aria-current")).toBe("page");
  const fits = await nav.evaluate((element) => {
    const row = element.querySelector("a")!.parentElement!;
    const links = [...row.children].map((link) => link.getBoundingClientRect());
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
  await open("/app");
  await page.evaluate("document.fonts.ready");
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Muz/ }).click();
  await page.keyboard.press("Escape");
  await open("/app/week");
  await open("/app/targets");
  await open("/app/account");
  await open("/app/history");
  for (const path of ["/app/login", "/app/signup", "/app/error"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("h1").first().waitFor();
    await page.evaluate("document.fonts.ready");
  }
  page.off("request", listen);

  const origin = new URL(site.appUrl).origin;
  expect(urls.filter((url) => !url.startsWith("data:") && new URL(url).origin !== origin)).toEqual([]);
  const fonts = urls.filter((url) => url.endsWith(".woff2")).map((url) => new URL(url).pathname);
  expect(fonts.length).toBeGreaterThan(0);
  // Tek yazı ailesi var; kopyalanacak adres ve kod aygıtın kendi eş aralıklı yazısıyla görünür.
  expect(fonts.filter((path) => !path.includes("archivo"))).toEqual([]);
});
