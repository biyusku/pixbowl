import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { withoutWater } from "../../src/server/services/water-nutrient.ts";
import { THREE_ENTRIES } from "../services/helpers.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const text = () => page.locator("main").innerText();
/** Açık "Tüm besinler" listesindeki satır. */
const nutrient = (name: string) =>
  page.getByRole("region", { name: "Tüm besinler" }).getByRole("listitem", { name, exact: true });
/** Liste kapalı gelir; bütün satırlar açılınca görünür. */
const opener = () => page.getByRole("button", { name: /^Tüm besinler/ });
const showAll = async () => {
  if ((await opener().count()) > 0) await opener().click();
};
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
  await showAll();
};

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

async function shot(name: string) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true });
}

test("kaydı olmayan gün bunu söyler, sıfır göstermez ve eklemeye götürür", async () => {
  await page.getByText("Bu günde kayıt yok.").waitFor();
  await page.getByRole("button", { name: "İlk kaydı ekle" }).click();
  await page.getByRole("dialog").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  expect(await page.locator("main header").innerText()).toContain("19 Aralık Cumartesi");
  // Su kartı ayrıdır: içilmemiş su bilinen bir sıfırdır, yenmemiş yemeğin sıfırı ise yazılmaz.
  const shown = await text();
  const none = /\b0\s+litre su/;
  expect(shown).toMatch(none);
  expect(shown.replace(none, "")).not.toMatch(/\b0\b/);
});

test("Claude'un yazdığı üç kayıt sayfa öne gelince görünür; sayılar özetle aynıdır", async () => {
  await claude.addEntries(...THREE_ENTRIES);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();
  await showAll();
  await shot("gun");

  const headline = (await page.getByRole("region", { name: "Günün özeti" }).textContent()) ?? "";
  expect(headline).toContain("1.095");
  expect(headline).toMatch(/Protein\s*32 g/);
  expect(await nutrient("Sodyum").textContent()).toContain("2.460 mg");

  const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 });
  // Suyun yeri kendi kartıdır.
  expect(await nutrient("Su").count()).toBe(0);
  for (const { name, unit, total } of withoutWater((await getSummary(claude.me, { date: "2026-12-19" })).nutrients)) {
    expect(await nutrient(name).textContent()).toContain(total === null ? "verisi yok" : `${format.format(total)} ${unit}`);
  }
});

test("durum yazıyla ve işaretle okunur: aşılan, tutan, eksik; hedefsiz besinin yüzdesi yoktur", async () => {
  await claude.addEntries({ ...THREE_ENTRIES[0], name: "Takviye", nutrients: { magnesium: 92, zinc: 5.44, calcium: 500, fiber: 10 } } as never);
  await open("/app");
  const sodium = await nutrient("Sodyum").textContent();
  expect(sodium).toMatch(/%\d+ aşıldı/);
  expect(sodium).toContain("sınır 2.300 mg");
  expect(await nutrient("Magnezyum").textContent()).toMatch(/400 mg, hedef 400 mg[\s\S]*%100 tamam/);
  expect(await nutrient("Çinko").textContent()).toMatch(/%49 eksik/);
  expect(await nutrient("Kalsiyum").textContent()).not.toMatch(/eksik|tamam|aşıldı/);
  for (const [name, mark] of [["Sodyum", "over"], ["Magnezyum", "met"], ["Çinko", "low"]] as const) {
    expect(await nutrient(name).locator("[data-mark]").getAttribute("data-mark")).toBe(mark);
  }
  expect(await nutrient("Kalori").textContent()).not.toContain("%");
  // Açık listede çubuk yoktur.
  expect(await page.getByRole("region", { name: "Tüm besinler" }).locator("[data-bar]").count()).toBe(0);

  // Üstteki makrolar da yalnızca çubuğun rengine bırakılmaz: ekran okuyucu "Lif, en az 10 g, eksik" okur; gözle ≥
  // işareti, çubuk ve ▼ görünür.
  const headline = page.getByRole("region", { name: "Günün özeti" });
  expect(await headline.textContent()).toMatch(/Lif\s*en az\s*10 g\s*eksik/);
  expect(await headline.locator("[data-mark]").count()).toBe(1);
});

test("boş ile sıfır ayrıdır; verisi eksik besin bunu belli eder, işaretin anlamı bir kez yazar", async () => {
  const iron = nutrient("Demir");
  expect(await iron.textContent()).toContain("verisi yok");
  expect(await iron.textContent()).not.toMatch(/%|\b0\b/);
  expect(await nutrient("Magnezyum").textContent()).toContain("en az 400 mg");
  expect(await nutrient("Magnezyum").locator("[data-at-least]").count()).toBe(1);
  // Kaç kayıtta bilindiği satırlarda yinelenmez; işaretin ne dediği listenin altında bir kez yazar.
  expect(await text()).not.toMatch(/kayıttan/);
  expect(await page.getByText(/işaretli değerin bazı kayıtlarda verisi yok/).count()).toBe(1);

  await claude.addEntries({ ...THREE_ENTRIES[0], name: "Su", nutrients: { iron: 0 } } as never);
  await open("/app");
  expect(await iron.textContent()).toMatch(/en az 0 mg[\s\S]*%0/);
  expect(await iron.textContent()).not.toContain("verisi yok");
});

test("düşük güvenli kayıt işaretlidir, kalorinin ne kadarının tahmin olduğu bir kez yazar", async () => {
  const entry = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name, exact: true });
  expect(await entry("Kabak çekirdeği").textContent()).toMatch(/56 g, tahmin\s*320 kcal/);
  expect(await entry("Soslu makarna").textContent()).not.toContain("tahmin");
  expect(await entry("Takviye").innerText()).toMatch(/bilinmiyor$/);
  expect(await entry("Takviye").innerText()).not.toMatch(/\b0\b/);
  expect(await page.locator("main").getByText(/Kalorinin/).allTextContents()).toEqual(["Kalorinin %29’u tahmin."]);
});

test("bütün öğünler tek karttadır; kalorisi hiç bilinmeyen öğün 0 değil, bilinmediğini yazar", async () => {
  await claude.addEntries({ ...THREE_ENTRIES[0], name: "D vitamini", meal: "supplement", eaten_at: "2026-12-15", nutrients: { vitamin_d: 25 } } as never);
  await claude.addEntries({ ...THREE_ENTRIES[0], meal: "lunch", eaten_at: "2026-12-15" } as never);
  await open("/app?day=2026-12-15");
  const list = page.getByRole("region", { name: "Ne yedin" });
  const cards = await list.getByRole("region").evaluateAll((meals) => new Set(meals.map((meal) => meal.parentElement)).size);
  expect(await list.getByRole("region").count()).toBe(2);
  expect(cards).toBe(1);
  expect(await list.getByRole("region", { name: "Takviye" }).innerText()).toMatch(/^Takviye\s+bilinmiyor\s+D vitamini[\s\S]*bilinmiyor$/);
  await open("/app");
});

test("bir kaydının kalorisi bilinmeyen öğünün toplamı ≥ ile yazar; hepsi bilinen öğünde işaret yoktur", async () => {
  const add = (meal: string, name: string, nutrients: object) =>
    claude.addEntries({ ...THREE_ENTRIES[0], meal, name, eaten_at: "2026-12-14", nutrients } as never);
  await add("breakfast", "Simit", { energy: 300 });
  await add("breakfast", "Peynir", { energy: 100 });
  await add("dinner", "Çorba", { energy: 180 });
  await add("dinner", "Turşu", { sodium: 900 });
  await open("/app?day=2026-12-14");
  const total = (name: string) =>
    page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name }).locator("div", { has: page.getByRole("heading", { level: 3 }) });
  expect(await total("Akşam").textContent()).toMatch(/^Akşam\D*en az\D*180 kcal$/);
  expect(await total("Akşam").locator("[data-at-least]").count()).toBe(1);
  expect(await total("Kahvaltı").textContent()).toBe("Kahvaltı400 kcal");
  expect(await total("Kahvaltı").locator("[data-at-least]").count()).toBe(0);
  await open("/app");
});

test("kayıtlar öğünlere göredir, saat profilin saat dilimindedir", async () => {
  await claude.addEntries({ ...THREE_ENTRIES[0], name: "Menemen", meal: "breakfast", eaten_at: "2026-12-19T06:15:00Z" } as never);
  await open("/app");
  const section = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name });
  expect(await section("Kahvaltı").innerText()).toMatch(/^Kahvaltı[\s\S]*Menemen/);
  expect(await section("Öğle").innerText()).toContain("Soslu makarna");
  expect(await section("Ara öğün").innerText()).toContain("Kabak çekirdeği");
  expect(await section("Akşam").count()).toBe(0);
  await section("Kahvaltı").getByRole("button", { name: /Menemen/ }).click();
  expect(await page.getByRole("dialog").getByLabel("Saat", { exact: true }).inputValue()).toBe("09:15");
  await page.getByRole("dialog").getByRole("button", { name: "Kapat" }).click();
});

test("önceki ve sonraki güne geçilir, bugüne dönülür; başlık günün adını, altı tarihini söyler", async () => {
  await claude.addEntries({ ...THREE_ENTRIES[0], name: "Dünkü çorba", eaten_at: "2026-12-18" } as never);
  const heading = (name: string) => page.getByRole("heading", { name, level: 1, exact: true }).waitFor();
  const header = () => page.locator("main header").textContent();
  await page.getByRole("link", { name: "Önceki gün" }).click();
  await heading("Dün");
  expect(await header()).toContain("18 Aralık Cuma");
  expect(await text()).toContain("Dünkü çorba");
  expect(new URL(page.url()).search).toBe("?day=2026-12-18");
  await page.reload();
  await heading("Dün");
  await page.getByRole("link", { name: "Önceki gün" }).click();
  await heading("Perşembe");
  expect(await header()).toContain("17 Aralık Perşembe");
  await page.getByRole("link", { name: "Sonraki gün" }).click();
  await page.getByRole("link", { name: "Sonraki gün" }).click();
  await heading("Bugün");
  expect(new URL(page.url()).search).toBe("");
  expect(await page.getByRole("link", { name: "Bugüne dön" }).count()).toBe(0);
  await page.getByRole("link", { name: "Sonraki gün" }).click();
  await heading("Yarın");
  expect(await header()).toContain("20 Aralık Pazar");
  await page.getByRole("link", { name: "Bugüne dön" }).click();
  await heading("Bugün");
  await page.goBack();
  await heading("Yarın");
});

test("geçersiz gün ve ulaşılamayan sunucu ne olduğunu söyler, sayfa boş kalmaz", async () => {
  await open("/app?day=2026-02-30");
  expect(await text()).toMatch(/Gün açılamadı[\s\S]*2026-02-30/);
  await page.getByRole("link", { name: "Bugüne dön" }).click();
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();

  await page.route("**/api/summary*", (route) => route.abort());
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByText("Tazelenemedi").waitFor();
  expect(await text()).toContain("Soslu makarna");
  await page.reload();
  await page.getByText("Sunucuya ulaşılamadı.").waitFor();
  await page.unroute("**/api/summary*");
  await page.getByRole("button", { name: "Yeniden dene" }).click();
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();

  // Sunucu hiç yanıt vermiyor (oturum denetimi dahil): sayfa giriş sayfasına atmaz, betik hatası da çıkmaz.
  await page.route("**/api/**", (route) => route.abort());
  await page.reload();
  await page.getByRole("heading", { name: "Gün açılamadı", level: 1 }).waitFor();
  // Okuma isteğinde kullanıcının yazdığı bir şey yoktur; formun "yazdıkların duruyor" iletisi çıkmaz.
  expect(await text()).toContain("Sunucuya ulaşılamadı.");
  expect(await text()).not.toContain("Yazdıkların");
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe("/app");
  expect(site.pageErrors).toEqual([]);
  await page.unroute("**/api/**");
});

test("hedefi hiç olmayan kullanıcı toplamları görür, durum ve çubuk görmez", async () => {
  const keys = (await getSummary(claude.me)).nutrients.map(({ key }) => key);
  await setTargets(claude.me, { actor: "claude" }, {
    targets: keys.map((nutrient_key) => ({ nutrient_key, amount: null, type: "min" as const, valid_from: "2026-12-18" })),
  });
  await open("/app?day=2026-12-18");
  expect(await nutrient("Sodyum").textContent()).toContain("2.400 mg");
  // Hedefin adı yalnızca onu hesaplamaya götüren satırda ve su kartının "Hedef koy" düğmesinde geçer.
  const shown = await text();
  expect(shown.split("Hedeflerini hesapla")).toHaveLength(2);
  expect(shown.split("Hedef koy")).toHaveLength(2);
  expect(shown.replace("Hedeflerini hesapla", "").replace("Hedef koy", "")).not.toMatch(/eksik|tamam|aşıldı|hedef|sınır|%/i);
  expect(await page.locator("main [data-bar], main [data-mark]").count()).toBe(0);
  // Kapalıyken de ne "Dikkat çekenler" ne "eksik besin yok" cümlesi vardır: hedef yoksa ikisi de bir şey söylemez.
  await page.getByRole("button", { name: "Daha az göster" }).click();
  await page.getByRole("region", { name: "Besinler", exact: true }).waitFor();
  expect(await page.getByRole("region", { name: "Besinler", exact: true }).innerText()).toMatch(/^Besinler\s+Tüm besinler$/);
});

test("gün sayfasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
