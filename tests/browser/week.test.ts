import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { getSummary } from "../../src/server/services/summary.ts";
import { inkOf } from "./ink.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";
import { clear, drink, eat, goals } from "./week-sample.ts";

// Hafta sayfasının başlığı, adresi ve sahne kartı (docs/parca-4c.md, "Hafta sayfası").

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const TODAY = "2026-12-19";

const scene = () => page.getByRole("region", { name: "Haftanın özeti" });
const header = () => page.locator("main header");
const column = (day: string) => scene().getByRole("link", { name: new RegExp(`^${day}`) });
const link = (name: string) => page.getByRole("link", { name, exact: true });
const open = async (address = "/app/week") => {
  await page.goto(`${site.appUrl}${address}`);
  await scene().waitFor();
};
const dates = (text: string) => header().getByText(text, { exact: true }).waitFor();
const at = () => new URL(page.url()).pathname + new URL(page.url()).search;

/** Pzt aralıkta, Sal aşmış, Çar boş, Per eksik, Cum tam, bugün arada. */
async function usualWeek() {
  await goals(claude, ["energy", 2400, "around", "2026-12-01"]);
  for (const [day, energy] of [["14", 2310], ["15", 2900], ["17", 1100], ["18", 2400], ["19", 1982]] as const) await eat(claude, `2026-12-${day}`, { energy });
}

beforeAll(async () => {
  site = await openSite({ viewport: { width: 390, height: 844 } });
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

beforeEach(async () => {
  await clear(claude);
  await usualWeek();
});

test("kart haftanın ortalamasını, yüzdesini ve her günü sunucudaki gibi söyler", async () => {
  await open();
  await dates("14–20 Aralık");
  const energy = (await getSummary(claude.me, { period: "week", date: TODAY })).nutrients[0]!;
  expect([energy.daily_average, energy.target_percent]).toEqual([2138, 89]);
  expect(await scene().innerText()).toMatch(/2\.138\s*kcal\s*günlük ortalama, hedefin %89’u/);
  const names = await scene().getByRole("link").evaluateAll((links) => links.map((element) => element.getAttribute("aria-label")));
  expect(names).toEqual([
    "14 Aralık Pazartesi: 2.310 kcal, hedefin %96’sı, tamam",
    "15 Aralık Salı: 2.900 kcal, hedefin %121’i, aşıldı",
    "16 Aralık Çarşamba: kayıt yok",
    "17 Aralık Perşembe: 1.100 kcal, hedefin %46’sı, eksik",
    "18 Aralık Cuma: 2.400 kcal, hedefin %100’ü, tamam",
    "19 Aralık Cumartesi: 1.982 kcal, hedefin %83’ü",
    "20 Aralık Pazar: kayıt yok",
  ]);
  expect(await scene().locator("[aria-current=date]").getAttribute("aria-label")).toContain("19 Aralık");
  // Ortalama eksik ya da aşılmış değilken durum sözcüğü ve "değişti" yazısı yoktur.
  expect(await scene().locator("p").allInnerTexts()).toEqual(["günlük ortalama, hedefin %89’u"]);
});

test("ortalama aşılmış ya da eksikse sözcüğü de yazar", async () => {
  for (const [amount, word] of [[1500, "aşıldı"], [5000, "eksik"]] as const) {
    await goals(claude, ["energy", amount, "around", "2026-12-01"]);
    await open();
    expect(await scene().locator("p").first().innerText()).toContain(word);
  }
});

test("sütuna dokununca o günün sayfası açılır; geri tuşu haftaya döner", async () => {
  await open("/app/week?day=2026-12-14");
  await column("15 Aralık").click();
  await page.getByRole("heading", { name: "Salı", level: 1 }).waitFor();
  expect(at()).toBe("/app?day=2026-12-15");
  await page.goBack();
  await column("19 Aralık").click();
  await page.getByRole("heading", { name: "Bugün", level: 1 }).waitFor();
  expect(at()).toBe("/app");
});

test("önceki, sonraki, bu hafta, geri ve yenileme doğru haftayı açar; bu haftadan ileri gidilmez", async () => {
  await eat(claude, "2026-12-08", { energy: 1500 });
  await open();
  await dates("14–20 Aralık");
  const next = page.getByRole("link", { name: "Sonraki hafta" });
  expect(await next.getAttribute("aria-disabled")).toBe("true");
  expect(await link("Bu haftaya dön").count()).toBe(0);
  await link("Önceki hafta").click();
  await dates("7–13 Aralık");
  expect(at()).toBe("/app/week?day=2026-12-07");
  await scene().getByText("1.500").waitFor();
  await link("Önceki hafta").click();
  await dates("30 Kasım – 6 Aralık");
  await scene().getByText("Bu haftada kayıt yok.").waitFor();
  await page.reload();
  await dates("30 Kasım – 6 Aralık");
  await page.goBack();
  await dates("7–13 Aralık");
  await next.click();
  await dates("14–20 Aralık");
  expect(at()).toBe("/app/week");
  await page.goBack();
  await link("Bu haftaya dön").click();
  await dates("14–20 Aralık");
  await scene().getByText("2.138").waitFor();
  // Haftanın ortasındaki gün de o haftayı açar; yılı değişen hafta yılıyla yazılır.
  await open("/app/week?day=2026-12-10");
  await dates("7–13 Aralık");
  await open("/app/week?day=2027-01-01");
  await dates("28 Aralık – 3 Ocak 2027");
  await scene().getByText("Bu hafta henüz gelmedi.").waitFor();
});

test("bozuk gün ne olduğunu söyler ve bu haftaya döndürür", async () => {
  for (const day of ["2026-02-30", "dün"]) {
    await page.goto(`${site.appUrl}/app/week?day=${day}`);
    await page.getByRole("heading", { name: "Hafta açılamadı" }).waitFor();
    expect(await page.locator("main").innerText()).toContain(`Adresteki gün: ${day}.`);
    await link("Bu haftaya dön").click();
    await scene().getByText("2.138").waitFor();
  }
  // Gezinirken de: elde başka haftanın verisi varken bozuk adres onu bu haftanınmış gibi göstermez.
  await page.goBack();
  await page.getByRole("heading", { name: "Hafta açılamadı" }).waitFor();
});

test("başlık beklemeden yeni haftayı söyler; geç gelen eski yanıt ekrandakinin üstüne yazılmaz", async () => {
  await eat(claude, "2026-12-08", { energy: 1500 });
  await eat(claude, "2026-12-01", { energy: 1700 });
  await open();
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let late = 0;
  await page.route("**/api/series?date_from=2026-12-07*", async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
    late++;
  });
  await link("Önceki hafta").click();
  await dates("7–13 Aralık");
  // Yanıt beklenirken önceki haftanın sayıları görünmez, düğmeler çalışır.
  expect(await scene().count()).toBe(0);
  await link("Önceki hafta").click();
  await dates("30 Kasım – 6 Aralık");
  await scene().getByText("1.700").waitFor();
  release();
  await expect.poll(() => late).toBe(1);
  await page.waitForTimeout(200);
  expect(await scene().innerText()).toContain("1.700");
  await dates("30 Kasım – 6 Aralık");
  await page.unroute("**/api/series?date_from=2026-12-07*");
});

test("hafta içinde hedef değiştiyse kart bunu söyler, değişmediyse ya da aynı değer yeniden yazıldıysa söylemez", async () => {
  const changed = scene().getByText(/^Hedef hafta içinde/);
  await goals(claude, ["energy", 2400, "around", "2026-12-16"]);
  await open();
  expect(await changed.count()).toBe(0);
  await goals(claude, ["energy", 2000, "around", "2026-12-18"]);
  await open();
  expect(await changed.innerText()).toBe("Hedef hafta içinde değişti: her gün kendi hedefine, ortalama son hedefe göre.");
  expect(await column("14 Aralık").getAttribute("aria-label")).toContain("%96’sı, tamam");
  expect(await column("18 Aralık").getAttribute("aria-label")).toContain("%120’si, aşıldı");
  // Haftadan sonra başlayan hedef bu haftayı ilgilendirmez.
  await clear(claude);
  await usualWeek();
  await goals(claude, ["energy", 2000, "around", "2026-12-20"]);
  await open();
  expect(await changed.count()).toBe(0);
  await goals(claude, ["energy", null, "around", "2026-12-19"]);
  await open();
  expect(await changed.innerText()).toBe("Hedef hafta içinde kaldırıldı: günler kendi hedefine göre, ortalamanın hedefi yok.");
});

test("kısmen eksik günde ve ortalamada 'en az' yazar; kalorisi hiç bilinmeyen gün 0 değildir", async () => {
  await eat(claude, "2026-12-17", { protein: 20 });
  await eat(claude, "2026-12-16", { protein: 20 });
  await open();
  expect(await column("17 Aralık").getAttribute("aria-label")).toContain("en az 1.100 kcal");
  expect(await column("16 Aralık").getAttribute("aria-label")).toBe("16 Aralık Çarşamba: kalori verisi yok");
  expect(await column("14 Aralık").getAttribute("aria-label")).not.toContain("en az");
  expect(await scene().locator("strong").innerText()).toMatch(/^en az\s*1\.782$/);
  expect(await column("16 Aralık").locator("[data-column]").getAttribute("data-column")).toBe("verisi yok");
  await clear(claude);
  await eat(claude, TODAY, { protein: 20 });
  await open();
  await scene().getByText("Kalori verisi yok").waitFor();
  expect(await scene().innerText()).not.toMatch(/\b0\b/);
});

test("beş kat yenen gün, tek günlü hafta, hedefsiz hafta ve boş hafta kartı bozmaz, sıfır yazmaz", async () => {
  const height = async (day: string) => (await column(day).locator("[data-column]").boundingBox())!.height;
  await eat(claude, "2026-12-16", { energy: 12000 });
  await open();
  expect(await column("16 Aralık").locator("[data-column]").getAttribute("data-column")).toBe("taşıyor");
  expect(await height("18 Aralık")).toBeGreaterThan(45);
  expect(await height("16 Aralık")).toBeLessThanOrEqual(92);

  await clear(claude);
  await eat(claude, TODAY, { energy: 1800 });
  await open();
  expect(await scene().locator("p").first().innerText()).toBe("günlük ortalama, hedef yok");
  expect(await scene().locator("[data-band], [data-line]").count()).toBe(0);
  expect(await column("19 Aralık").getAttribute("aria-label")).toBe("19 Aralık Cumartesi: 1.800 kcal");

  await clear(claude);
  await goals(claude, ["energy", 2400, "around", "2026-12-01"]);
  await open();
  await scene().getByText("Bu haftada kayıt yok.").waitFor();
  expect(await scene().innerText()).not.toMatch(/\d/);
  expect(await scene().getByRole("link").count()).toBe(7);
});

for (const width of [390, 360]) {
  test(`${width} px: kartın her yazısı görselin en açık bölgesinde okunur, koyuluğun kenarı yoktur; sütunlar parmağa yeter`, async () => {
    await page.setViewportSize({ width, height: 844 });
    const ink = inkOf(page, "Haftanın özeti");
    const check = async (state: string, least = 10) => {
      await open();
      await page.evaluate("document.fonts.ready");
      expect(await ink.unreadable(least), state).toEqual([]);
      expect(await ink.overflowing(), state).toEqual([]);
      expect(await ink.shadeEdges(), state).toEqual([]);
      for (const day of await scene().getByRole("link").all()) {
        const box = (await day.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(41);
        expect(box.height).toBeGreaterThanOrEqual(48);
      }
    };
    await check("olağan");
    await goals(claude, ["energy", 2000, "around", "2026-12-18"]);
    await check("hedefi değişmiş, resim kararmamış", 11);
    await eat(claude, "2026-12-15", { energy: 60000 });
    await eat(claude, "2026-12-15", { protein: 1 });
    await check("beş haneli, aşılmış, hedefi değişmiş, eksik verili", 12);
    await clear(claude);
    await check("boş", 9);
    await drink(claude, "2026-12-15", 250);
    await check("yalnızca su", 9);
    await page.setViewportSize({ width: 390, height: 844 });
  });
}

test("görsel yüklenmezse yazı gece zemininde okunur", async () => {
  await page.route("**/sahne-gece*.png", (route) => route.abort());
  await open();
  expect(await inkOf(page, "Haftanın özeti").unreadable(10)).toEqual([]);
  await page.unroute("**/sahne-gece*.png");
});

test("Hedefler'de değişen hedefi hafta yenilenmeden gösterir; Ekle bugüne ekler", async () => {
  await open();
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  expect(await tab("Hafta").getAttribute("aria-current")).toBe("page");
  await page.evaluate("window.sameDocument = true");
  await tab("Hedefler").click();
  await page.getByRole("region", { name: "Günlük hedefler" }).getByRole("button", { name: /^Kalori/ }).click();
  await page.getByRole("dialog").getByLabel("Günde kaç kcal").fill("2138");
  await page.getByRole("dialog").getByRole("button", { name: "Kaydet" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await tab("Hafta").click();
  await scene().getByText("günlük ortalama, hedefin %100’ü").waitFor();
  expect(await page.evaluate("window.sameDocument")).toBe(true);
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.getByRole("dialog").waitFor();
  expect(at()).toBe("/app");
});

test("sunucuda pazartesi 03:30 iken bu hafta önceki haftadır; 04:00'te yenisi başlar", async () => {
  await site.stopServer();
  await site.startServer({ clock: "2026-12-21T00:30:00Z" });
  await open();
  await dates("14–20 Aralık");
  expect(await scene().locator("[aria-current=date]").getAttribute("aria-label")).toContain("20 Aralık Pazar");
  expect(await page.getByRole("link", { name: "Sonraki hafta" }).getAttribute("aria-disabled")).toBe("true");
  await site.stopServer();
  await site.startServer({ clock: "2026-12-21T01:00:30Z" });
  await open();
  await dates("21–27 Aralık");
  await link("Önceki hafta").click();
  await scene().getByText("2.138").waitFor();
});

test("hafta sayfasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
