import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { getHistory } from "../../src/server/services/history.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { logWater } from "../../src/server/services/water.ts";
import { freeEntry } from "../services/helpers.ts";
import { addSampleHistory, claudeAt, clearHistory, senAt } from "./history-sample.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Geçmiş sayfası ve ayrıntı penceresi (docs/parca-4d.md, ölçüt 1, 4–7, 9, 17).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const NOW = "2026-12-19T17:30:00Z";
const dialog = () => page.getByRole("dialog");
const rows = () => page.locator("main [data-change]");
const row = (name: string | RegExp) => page.locator("main").getByRole("button", { name });
const card = (name: string) => page.getByRole("region", { name, exact: true });
const older = () => page.getByRole("button", { name: "Daha eskiler" });
/** Liste bitti: düğme "Yükleniyor…" halinden de çıktı. */
const ended = () => page.getByRole("button", { name: /^(Daha eskiler|Yükleniyor…)$/ }).waitFor({ state: "detached" });
const open = async (path = "/app/history") => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};
const shownIds = () => rows().evaluateAll((items) => items.map((item) => Number(item.getAttribute("data-change"))));
const comeBack = () => page.evaluate("dispatchEvent(new Event('focus'))");
/** `count` serbest kayıt, birer dakika arayla. */
const addMany = async (count: number, day = "2026-12-18") => {
  for (let index = 0; index < count; index++) {
    const minute = `${String(8 + Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}`;
    await createEntries(claude.me, claudeAt(`${day}T${minute}`), { entries: [freeEntry({ name: `${day} ${index}`, eaten_at: day })] });
  }
};

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: NOW });
  claude = asClaude(site);
});
afterAll(async () => {
  await claude?.close();
  await site?.close();
});
beforeEach(() => clearHistory(claude));

test("Hesap'taki satırdan girilir, geri düğmesi Hesap'a döner; Hesap simgesi etkin kalır", async () => {
  await open("/app/account");
  await page.getByRole("link", { name: /^Geçmiş/ }).click();
  await page.getByRole("heading", { level: 1, name: "Geçmiş" }).waitFor();
  expect(new URL(page.url()).pathname).toBe("/app/history");
  const active = page.getByRole("navigation", { name: "Sayfalar" }).locator("[aria-current]");
  expect(await active.evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")))).toEqual(["Hesap"]);
  await page.getByRole("link", { name: "Hesap’a dön" }).click();
  await page.getByRole("heading", { level: 1, name: "Hesap" }).waitFor();
});

test("değişiklikler en yenisi başta, güne göre kartlarda; kim, ne ve ne zaman yazar", async () => {
  await addSampleHistory(claude);
  await open();
  await rows().first().waitFor();
  const lines = (day: string) => card(day).locator("[data-change]").evaluateAll((items) => items.map((item) => (item as unknown as { innerText: string }).innerText.split("\n").filter(Boolean)));
  expect(await lines("Bugün")).toEqual([
    ["Tavuk göğsü", "Sen düzelttin: 200 g yerine 250 g", "14:20"],
    ["Tavuk göğsü", "Claude ekledi: öğle, 200 g", "13:10"],
    ["Pilav", "Claude ekledi: öğle, 180 g", "13:10"],
    ["Ayran", "Sen sildin", "12:58"],
    ["Yulaf ezmesi", "Claude ekledi: kahvaltı, 60 g", "08:15"],
  ]);
  expect(await lines("Dün")).toEqual([
    ["Sodyum hedefi", "Sen koydun: en çok 2.000 mg", "22:41"],
    ["Ceviz", "Claude geri getirdi", "20:05"],
    ["Profil", "Sen değiştirdin: kilo 78 kg yerine 76 kg", "19:30"],
    ["Ev yapımı mercimek çorbası", "Claude yiyeceklerine ekledi", "19:12"],
  ]);
  expect(await page.locator("main h2").allInnerTexts()).toEqual(["Bugün", "Dün", "15 Aralık Salı", "14 Aralık Pazartesi"]);
  expect(await older().count()).toBe(0);
});

/** Penceredeki tablo, satır satır. */
const table = () => dialog().getByRole("row").evaluateAll((items) => items.map((item) => (item as unknown as { innerText: string }).innerText.split(/\t|\n/).map((text) => text.trim()).filter(Boolean)));

test("düzeltmenin ayrıntısı yalnızca değişenleri önce ve sonra sütunlarıyla gösterir", async () => {
  await addSampleHistory(claude);
  await open();
  const opener = row(/^Tavuk göğsü.*düzelttin/);
  await opener.focus();
  await page.keyboard.press("Enter");
  await dialog().getByRole("heading", { name: "Tavuk göğsü" }).waitFor();
  expect(await dialog().innerText()).toContain("Sen düzelttin, bugün 14:20");
  expect(await table()).toEqual([
    ["Önce", "Sonra"],
    ["Miktar", "200 g", "250 g"],
    ["Kalori", "330 kcal", "413 kcal"],
    ["Protein", "62 g", "78 g"],
    ["Yağ", "7 g", "9 g"],
    ["Kalsiyum", "30 mg", "38 mg"],
    ["Demir", "2 mg", "2,5 mg"],
  ]);
  // Buradan hiçbir şey değiştirilmez: yalnızca kapatma düğmesi ve kaydın gününe bağlantı vardır.
  expect(await dialog().getByRole("button").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")))).toEqual(["Kapat"]);
  expect(await dialog().locator("input, select, textarea").count()).toBe(0);
  expect(await page.evaluate("document.activeElement?.closest('dialog') !== null")).toBe(true);
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });
  expect(await page.evaluate("document.activeElement?.innerText")).toContain("200 g yerine 250 g");
});

test("ekleme, silme ve hedef ayrıntısı tek sütunludur; uzun not kendi satırında yazar", async () => {
  await addSampleHistory(claude);
  const note = "Tencerenin yarısı, üstüne limon ve pul biber";
  await createEntries(claude.me, claudeAt("2026-12-19T15:00"), { entries: [freeEntry({ note, eaten_at: "2026-12-19T14:30:00+03:00" })] });
  await updateEntry(claude.me, senAt("2026-12-19T15:10"), { id: 6, note: "Yarısı kaldı", nutrients: { protein: null } });
  await setTargets(claude.me, claudeAt("2026-12-19T15:20"), { targets: [{ nutrient_key: "sodium", amount: null, type: "max", valid_from: "2027-01-01" }] });
  await open();

  await row(/^Mercimek çorbası Claude ekledi/).click();
  expect(await table()).toEqual([
    ["Öğün", "Öğle"], ["Gün", "19 Aralık"], ["Saat", "14:30"], ["Kalori", "180 kcal"], ["Protein", "9 g"], ["Not", note], ["Güven", "Orta"], ["Kaynak", "Genel tahmin"],
  ]);
  await page.keyboard.press("Escape");

  await row(/^Mercimek çorbası Sen düzelttin/).click();
  expect(await table()).toEqual([["Önce", "Sonra"], ["Protein", "9 g", "bilinmiyor"], ["Not", `Önce: ${note}`, "Sonra: Yarısı kaldı"]]);
  await page.keyboard.press("Escape");

  await row(/^Ayran Sen sildin/).click();
  expect(await dialog().innerText()).toContain("Sen sildin, bugün 12:58");
  expect(await table()).toContainEqual(["Kalori", "74 kcal"]);
  await page.keyboard.press("Escape");

  await row(/^Sodyum hedefi Claude kaldırdı: 1 Ocak 2027 gününden başlayarak/).click();
  expect(await table()).toEqual([["Hedef", "Hedef yok"], ["Başlangıç", "1 Ocak 2027"]]);
  expect(await dialog().getByRole("link").count()).toBe(0);
});

test("Kaydın gününü aç, kaydın bugünkü gününü açar", async () => {
  await createEntries(claude.me, claudeAt("2026-12-19T12:00"), { entries: [freeEntry({ eaten_at: "2026-12-17" }), freeEntry({ name: "Bugünkü" })] });
  await open();
  await row(/^Mercimek/).click();
  await dialog().getByRole("link", { name: "Kaydın gününü aç" }).click();
  await page.getByRole("heading", { level: 1, name: "Perşembe" }).waitFor();
  expect(new URL(page.url()).search).toBe("?day=2026-12-17");
  await page.getByRole("region", { name: "Ne yedin" }).getByText("Mercimek çorbası").waitFor();
  await open();
  await row(/^Bugünkü/).click();
  await dialog().getByRole("link", { name: "Kaydın gününü aç" }).click();
  await page.getByRole("heading", { level: 1, name: "Bugün" }).waitFor();
  await page.goto(`${site.appUrl}/app/history`);
});

test("suyun satırı miktarını söyler; ayrıntısı günü ve saatidir, oradan o güne gidilir", async () => {
  await logWater(claude.me, senAt("2026-12-19T09:30"), { drinks: [{ amount_ml: 250, drunk_at: "2026-12-18T21:15:00+03:00" }] });
  await logWater(claude.me, claudeAt("2026-12-19T10:00"), { drinks: [{ amount_ml: 330, day: "2026-12-16" }] });
  await open();
  await row(/^Su, 250 ml Sen ekledin/).click();
  expect(await dialog().getByRole("heading").first().innerText()).toBe("Su, 250 ml");
  expect(await dialog().innerText()).toContain("Sen ekledin, bugün 09:30");
  expect(await table()).toEqual([["Gün", "18 Aralık"], ["Saat", "21:15"]]);
  await page.keyboard.press("Escape");
  // Saati söylenmemiş suyun saati uydurulmaz.
  await row(/^Su, 330 ml Claude ekledi/).click();
  expect(await table()).toEqual([["Gün", "16 Aralık"]]);
  await dialog().getByRole("link", { name: "Kaydın gününü aç" }).click();
  await page.getByRole("heading", { level: 1, name: "Çarşamba" }).waitFor();
  expect(new URL(page.url()).search).toBe("?day=2026-12-16");
});

test("yüzden çok değişiklik sayfa sayfa açılır: sıra bozulmaz, yineleme ve boşluk yoktur, sonunda düğme kaybolur", async () => {
  await addMany(130);
  await open();
  await older().waitFor();
  expect(await shownIds()).toHaveLength(50);
  await older().click();
  await expect.poll(async () => (await shownIds()).length).toBe(100);
  await older().focus();
  await page.keyboard.press("Enter");
  await ended();
  expect(await shownIds()).toEqual(Array.from({ length: 130 }, (_, index) => 130 - index));
  // Düğme kaybolunca odak boşa düşmez, eklenen ilk satıra geçer.
  await expect.poll(() => page.evaluate("document.activeElement?.dataset?.change")).toBe("30");
});

test("öne gelince yeni satırlar başa gelir, açılmış eskiler durur, okunan yer kaymaz", async () => {
  await addMany(120);
  await open();
  await older().click();
  await expect.poll(async () => (await shownIds()).length).toBe(100);
  const reading = page.locator('[data-change="60"]');
  await reading.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 137);
  await page.waitForTimeout(200);
  const before = (await reading.boundingBox())!.y;

  // Araya bir sayfadan çok satır girer: baştaki sayfa eldekilere değmez, yine de boşluk kalmaz.
  await addMany(70, "2026-12-19");
  await comeBack();
  await expect.poll(async () => (await shownIds()).length).toBe(170);
  expect(await shownIds()).toEqual(Array.from({ length: 170 }, (_, index) => 190 - index));
  expect(Math.abs((await reading.boundingBox())!.y - before)).toBeLessThan(2);

  // Sayfanın başındayken yeni satır görünür yere gelir.
  await page.evaluate("scrollTo(0, 0)");
  await addMany(1, "2026-12-19");
  await comeBack();
  await page.locator('[data-change="191"]').waitFor();
  expect(await page.evaluate("scrollY")).toBe(0);
  expect((await rows().first().boundingBox())!.y).toBeLessThan(300);
  // Kalan eskiler hâlâ açılabilir.
  await older().click();
  await ended();
  expect(await shownIds()).toEqual(Array.from({ length: 191 }, (_, index) => 191 - index));
});

test("tazeleme sürerken açılan eski sayfa kaybolmaz", async () => {
  await addMany(120);
  await open();
  await older().waitFor();
  // Tazeleme eski sınırla başlar ve eski sayfadan sonra biter.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/changes\?limit=\d+$/, async (route) => {
    await held;
    await route.continue();
  }, { times: 1 });
  await comeBack();
  await older().click();
  await expect.poll(async () => (await shownIds()).length).toBe(100);
  release();
  await page.waitForTimeout(300);
  expect(await shownIds()).toEqual(Array.from({ length: 100 }, (_, index) => 120 - index));
  await page.unrouteAll();
});

test("daha eskiler okunamazsa liste kalır, hata düğmenin yanında yazar; yeniden basınca gelir", async () => {
  await addMany(60);
  await open();
  await older().waitFor();
  await page.route("**/api/changes?*before_id=*", (route) => route.abort());
  await older().click();
  await page.getByRole("alert").waitFor();
  expect(await page.getByRole("alert").innerText()).toMatch(/^Daha eskiler okunamadı\.\s+Sunucuya ulaşılamadı\.$/);
  const [alert, button] = [await page.getByRole("alert").boundingBox(), await older().boundingBox()];
  expect(button!.y - (alert!.y + alert!.height)).toBeLessThan(12);
  expect(await shownIds()).toHaveLength(50);
  await page.unroute("**/api/changes?*before_id=*");
  await older().click();
  await ended();
  expect(await shownIds()).toHaveLength(60);
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("tazelenemeyen liste durur ve eski olabileceği yazar; hiç açılamayan sayfa nedenini söyler", async () => {
  await addSampleHistory(claude);
  await open();
  await rows().first().waitFor();
  const count = await rows().count();
  await page.route("**/api/changes*", (route) => route.abort());
  await comeBack();
  await page.getByText("Tazelenemedi, görünen veri eski olabilir.").waitFor();
  expect(await rows().count()).toBe(count);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Geçmiş açılamadı" }).waitFor();
  await page.getByRole("link", { name: "Hesap’a dön" }).waitFor();
  await page.unrouteAll();
  await page.getByRole("button", { name: "Yeniden dene" }).click();
  await rows().first().waitFor();
});

test("hiç değişiklik yokken tek cümle yazar", async () => {
  await open();
  await page.getByText("Henüz bir değişiklik yok.").waitFor();
  expect(await page.locator("main").innerText()).toMatch(/^Geçmiş\s+Henüz bir değişiklik yok\.$/);
});

test("03:30'da sitede yapılan iş önceki günün kartındadır; gün sunucunun saatiyle döner", async () => {
  await createEntries(claude.me, claudeAt("2026-12-19T13:00"), { entries: [freeEntry()] });
  await site.stopServer();
  await site.startServer({ clock: "2026-12-20T00:30:00Z" });
  await open("/app");
  await page.getByRole("region", { name: "Ne yedin" }).getByRole("button", { name: /Mercimek/ }).click();
  await dialog().getByRole("button", { name: "Kaydı sil" }).click();
  await page.getByText("Silindi: Mercimek çorbası").waitFor();
  await restoreEntry(claude.me, claudeAt("2026-12-20T03:45"), { id: 1 });
  await open();
  await rows().first().waitFor();
  const texts = await card("Bugün").locator("[data-change]").allInnerTexts();
  expect(texts.map((text) => text.replace(/\s+/g, " "))).toEqual([
    "Mercimek çorbası Claude geri getirdi 03:45",
    expect.stringMatching(/^Mercimek çorbası Sen sildin 03:3\d$/),
    "Mercimek çorbası Claude ekledi: öğle 13:00",
  ]);

  await site.stopServer();
  await site.startServer({ clock: "2026-12-20T01:05:00Z" });
  await deleteEntry(claude.me, senAt("2026-12-20T04:01"), { id: 1 });
  await open();
  await rows().first().waitFor();
  expect(await card("Bugün").locator("[data-change]").count()).toBe(1);
  expect(await card("Dün").locator("[data-change]").count()).toBe(3);
  expect((await getHistory(claude.me, {}, new Date("2026-12-20T01:05:00Z"))).today).toBe("2026-12-20");
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
