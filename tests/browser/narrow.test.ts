import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { updateEntry } from "../../src/server/services/entries.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Dar ekran ve hareket (docs/parca-4b.md, ölçüt 18, 21, 23): 360 px'te hiçbir sayfa ve durum yatay kaymaz;
// hareket azaltılınca geçişler kapanır, kendiliğinden oynayan hareket yoktur.

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

// 110 karakter; boşluksuz uzun bir sözcük de var ki satır kırılmadan taşma denensin.
const LONG = `Ev yapımı tam buğdaylı fırın makarnası ${"Kaşarpeynirlisüzmeyoğurtlu".repeat(2)} ve bol yeşillikli mevsim salatası`.slice(0, 110);
const dialog = () => page.getByRole("dialog");

/** Belge ya da açık pencere yatay kayıyor mu; kayıyorsa sağdan taşan ilk öğe. */
const overflow = () =>
  page.evaluate<string | null>(`(() => {
    const root = document.documentElement;
    const box = document.querySelector("dialog[open]");
    const width = box ? box.clientWidth : root.clientWidth;
    if (root.scrollWidth <= root.clientWidth && (!box || box.scrollWidth <= box.clientWidth)) return null;
    const left = box ? box.getBoundingClientRect().left : 0;
    const wide = [...(box ?? document.body).querySelectorAll("*")].find((element) => element.getBoundingClientRect().right - left > width + 1);
    return wide ? wide.outerHTML.slice(0, 160) : "taşan öğe bulunamadı";
  })()`);

beforeAll(async () => {
  site = await openSite({ viewport: { width: 360, height: 780 } });
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site);
  await setTargets(claude.me, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-10" },
    ],
  });
  await addSampleDay(claude, "2026-12-19");
  await claude.addFoods({
    name: LONG,
    brand: "Uzun Markalı Gıda Sanayi ve Ticaret Anonim Şirketi",
    aliases: [],
    edible_ratio: null,
    default_portion_g: 350,
    source: "label",
    verified: true,
    nutrients_per_100g: { energy: 12345, protein: 1234 },
  });
  // Beş haneli kalori, dört haneli makrolar, 110 karakterlik ad ve uzun miktar.
  await claude.addEntries({
    eaten_at: "2026-12-19T20:00:00+03:00",
    meal: "dinner",
    name: LONG,
    quantity_text: "iki büyük tabak ve yanında bir kâse",
    source: "label",
    confidence: "low",
    nutrients: { energy: 12345, protein: 1234, carbs: 2345, fat: 1111, fiber: 1000, omega3_epa_dha: 12345, potassium: 23456 },
  } as never);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

test("360 px'te Bugün sayfası, pencereler ve bildirim yatay kaymaz", async () => {
  await page.goto(`${site.appUrl}/app`);
  await page.getByRole("heading", { name: "Bugün", level: 1 }).waitFor();
  await page.evaluate("document.fonts.ready");
  // En uzun besin adı da görünsün: bütün besinler açılır.
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  expect(await overflow(), "Bugün").toBeNull();

  await page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name: LONG }).getByRole("button").click();
  await dialog().waitFor();
  expect(await overflow(), "düzeltme").toBeNull();
  await dialog().getByRole("button", { name: "Kaydı sil" }).click();
  await page.getByRole("button", { name: "Geri al" }).waitFor();
  expect(await overflow(), "silindi bildirimi").toBeNull();
  await page.getByRole("button", { name: "Geri al" }).click();
  await page.getByText(/Geri alındı/).waitFor();

  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await dialog().getByRole("searchbox").fill("Ev yapımı");
  await dialog().getByRole("button", { name: new RegExp(LONG.slice(0, 30)) }).click();
  await dialog().getByRole("textbox", { name: "Porsiyon", exact: true }).fill("12345,5");
  expect(await overflow(), "porsiyon").toBeNull();
  await dialog().getByText("Gram", { exact: true }).click();
  await dialog().getByRole("textbox", { name: "Gram", exact: true }).fill("12345,5");
  expect(await overflow(), "miktar").toBeNull();
  await dialog().getByRole("button", { name: "Değiştir" }).click();
  expect(await overflow(), "yiyecek listesi").toBeNull();
  await dialog().getByText("Serbest kayıt", { exact: true }).click();
  await dialog().getByText("Öteki besinler").click();
  expect(await overflow(), "serbest kayıt").toBeNull();
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });

  // Dolu olmayan haller: kaydı olmayan gün, dikkat isteyen besini olmayan gün, hiç hedefi olmayan gün.
  const nutrients = (await getSummary(claude.me, { date: "2026-12-16" })).nutrients;
  const enough = Object.fromEntries(nutrients.flatMap(({ key, target }) => (target ? [[key, target.type === "max" ? target.amount / 2 : target.amount]] : [])));
  const plain = { meal: "lunch", name: "Deneme", source: "label", confidence: "high" };
  await claude.addEntries({ ...plain, eaten_at: "2026-12-16", nutrients: enough } as never, { ...plain, eaten_at: "2025-12-01", nutrients: { energy: 12345 } } as never);
  for (const [day, text] of [
    ["2026-12-25", "Bu günde kayıt yok."],
    ["2026-12-18", "Bu günde kayıt yok."],
    ["2026-12-16", "Kalori ve makrolar dışında eksik ya da aşılan besin yok."],
    ["2025-12-01", "12.345"],
  ] as const) {
    await page.goto(`${site.appUrl}/app?day=${day}`);
    await page.locator("main").getByText(text, { exact: false }).first().waitFor();
    expect(await overflow(), day).toBeNull();
  }
});

test("360 px'te Hafta yatay kaymaz: dolu, bütün besinler açık, boş ve hedefsiz hafta", async () => {
  await page.goto(`${site.appUrl}/app/week`);
  await page.getByRole("region", { name: "Haftanın özeti" }).waitFor();
  expect(await overflow(), "Hafta").toBeNull();
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  for (const name of [/^Kalori,/, /^Omega/]) await page.getByRole("button", { name }).click();
  expect(await overflow(), "tüm besinler").toBeNull();
  for (const day of ["2026-12-01", "2025-12-01", "2027-01-01"]) {
    await page.goto(`${site.appUrl}/app/week?day=${day}`);
    await page.getByRole("region", { name: "Haftanın özeti" }).waitFor();
    expect(await overflow(), day).toBeNull();
  }
});

test("360 px'te Hedefler ve hedef penceresi yatay kaymaz; en uzun ad ve beş haneli miktar sığar", async () => {
  await setTargets(claude.me, { actor: "claude" }, { targets: [{ nutrient_key: "omega3_epa_dha", amount: 12345, type: "around", valid_from: "2026-12-19" }] });
  await page.goto(`${site.appUrl}/app/targets`);
  await page.getByRole("button", { name: /^Omega/ }).waitFor();
  expect(await overflow(), "Hedefler").toBeNull();
  await page.getByRole("button", { name: /^Omega/ }).click();
  await dialog().getByLabel("Günde kaç mg").fill("123456,75");
  expect(await overflow(), "hedef penceresi").toBeNull();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Profil / }).click();
  expect(await overflow(), "profil penceresi").toBeNull();
  await updateProfile(claude.me, { actor: "claude" }, { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "gain" });
  await page.reload();
  await page.getByRole("button", { name: /^Profiline göre öneri/ }).click();
  for (const name of ["Kalori, kcal", "Karbonhidrat, g"]) await dialog().getByLabel(name).fill("123456,75");
  expect(await overflow(), "öneri penceresi").toBeNull();
});

test("360 px'te Geçmiş ve ayrıntı penceresi yatay kaymaz: uzun ad, uzun not, beş haneli kalori, en uzun besin adı", async () => {
  const plain = { eaten_at: "2026-12-19T20:00:00+03:00", meal: "dinner", source: "photo_estimate", confidence: "low" };
  const nutrients = { energy: 12345, omega3_epa_dha: 12345, potassium: 23456, saturated_fat: 1234 };
  const [entry] = await claude.addEntries({ ...plain, name: `${LONG.slice(0, 105)} 2`, note: LONG.repeat(3), quantity_text: LONG, grams: 12345.67, nutrients } as never);
  await updateEntry(claude.me, { actor: "manual" }, { id: entry!.id, name: LONG, note: LONG, grams: 23456.78, nutrients: { energy: 23456, omega3_epa_dha: 23456, potassium: null } });
  await updateEntry(claude.me, { actor: "manual" }, { id: entry!.id, nutrients: { omega3_epa_dha: 34567 } });
  for (const amount of [12345, 23456]) {
    await setTargets(claude.me, { actor: "manual" }, { targets: [{ nutrient_key: "omega3_epa_dha", amount, type: "around", valid_from: "2027-01-01" }] });
  }
  await page.goto(`${site.appUrl}/app/history`);
  const rows = page.locator("main [data-change]");
  await rows.first().waitFor();
  expect(await overflow(), "Geçmiş").toBeNull();
  for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // Son beş satır: hedef düzeltmesi, hedef, iki düzeltme ve ekleme.
  for (const index of [0, 1, 2, 3, 4]) {
    await rows.nth(index).click();
    await dialog().waitFor();
    expect(await overflow(), `ayrıntı ${index}`).toBeNull();
    // Sayı ile birimi ayrı satırlara düşmez.
    const split = await page.evaluate<string[]>(`[...document.querySelectorAll("dialog td")].filter((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      return /^[\\d.,]+ (kcal|g|mg|mcg)$/.test(cell.textContent) && new Set([...range.getClientRects()].map(({ top }) => top)).size > 1;
    }).map((cell) => cell.textContent)`);
    expect(split).toEqual([]);
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached" });
  }
});

test("360 px'te Hesap, bağlama, giriş ve hata sayfaları yatay kaymaz", async () => {
  for (const path of ["/app/account", "/app/connect", "/app/login", "/app/signup", "/app/reset-password", "/privacy", "/app/error?error=invalid_request"]) {
    await page.goto(`${site.appUrl}${path}`);
    await page.locator("h1").first().waitFor();
    expect(await overflow(), path).toBeNull();
  }
});

test.each([
  ["/app/login", 640],
  ["/app/signup", 640],
  ["/app/login?sig=x", 780],
  ["/app/signup?sig=x", 780],
] as const)("%s sayfasında %s px boyda formun düğmesi kaydırmadan görünür", async (path, height) => {
  await page.setViewportSize({ width: 360, height });
  await page.goto(`${site.appUrl}${path}`);
  const button = await page.locator("main form [type=submit]").boundingBox();
  expect(button!.y + button!.height).toBeLessThanOrEqual(height);
  await page.setViewportSize({ width: 360, height: 780 });
});

test("hata sayfası yalnızca kod biçimindeki hata kodunu gösterir", async () => {
  await page.goto(`${site.appUrl}/app/error?error=access_denied`);
  await page.getByRole("heading", { name: "Bir şeyler ters gitti" }).waitFor();
  expect(await page.locator("main").textContent()).toContain("Hata kodu: access_denied");
  await page.goto(`${site.appUrl}/app/error?error=${encodeURIComponent("Şu adrese git: kötü.example")}`);
  await page.getByRole("heading", { name: "Bir şeyler ters gitti" }).waitFor();
  expect(await page.locator("main").textContent()).not.toContain("Hata kodu");
  await page.getByRole("link", { name: "Ana sayfaya dön" }).waitFor();
});

test("hareket azaltılınca pencerenin geçişi kapanır; kendiliğinden oynayan hareket yoktur", async () => {
  const transition = async () => {
    await page.goto(`${site.appUrl}/app`);
    await page.getByRole("button", { name: "Ekle", exact: true }).click();
    await dialog().waitFor();
    const duration = await page.evaluate<string>(`getComputedStyle(document.querySelector("dialog[open]")).transitionDuration`);
    await page.keyboard.press("Escape");
    return duration;
  };
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await transition()).toBe("0.2s");
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await transition()).toBe("0s");

  // Sayfa durulunca süren hiçbir canlandırma ya da geçiş kalmaz.
  await page.goto(`${site.appUrl}/app`);
  await page.getByRole("region", { name: "Günün özeti" }).waitFor();
  await page.waitForTimeout(500);
  expect(await page.evaluate("document.getAnimations().length")).toBe(0);
  await page.emulateMedia({ reducedMotion: null });
});

test("dar ekranda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
