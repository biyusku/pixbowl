import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openPool } from "../../src/server/db/client.ts";
import { decorations, slidesSideways } from "./plain.ts";
import { enter, openSite, requestsDuring, type Site } from "./site.ts";

// İlk açılış (docs/parca-5c.md): yeni kişi rızadan başlar, hedeflerini hesaplar ya da geçer.

let site: Site;
let page: Page;
let appUrl: string;
let people = 0;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
const boxes = () => page.getByRole("checkbox");
const choose = (name: string) => page.locator("label").getByText(name, { exact: true }).click();
const next = () => page.getByRole("button", { name: "Devam et", exact: true });
const path = () => new URL(page.url()).pathname;

/** Yeni biri hesap açar. */
async function arrive() {
  await page.context().clearCookies();
  await page.goto(`${appUrl}/app/signup`);
  await enter(page, `yeni${++people}@example.com`, { button: "Hesap aç" });
  await heading("Başlamadan önce");
}
/** Rızasını da verir: sıradaki sayfa profildir. */
async function consent() {
  await arrive();
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Hedeflerin için");
}
/** Son sayfa: Claude'u sonraya bırakır. */
async function connectLater() {
  await heading("AI asistanını bağla");
  await click("Sonra bağlarım");
  await heading("Bugün");
}
async function sql(query: string) {
  const db = openPool(site.databaseUrl, { max: 1 });
  const { rows } = await db.$client.query(query);
  await db.$client.end();
  return rows;
}
const myTargets = () =>
  sql(`select nutrient_key, amount, type, valid_from::text from targets where user_id = (select id from "user" where email = 'yeni${people}@example.com') order by nutrient_key`);

/** Örnek ekrandaki kişi: 1994 doğumlu kadın, 165 cm, 62 kg, haftada 1–3 gün hareket, kiloyu korumak. */
async function fillProfile() {
  await choose("Kadın");
  await page.getByLabel("Doğum yılı").fill("1994");
  await page.getByLabel("Boy, cm").fill("165");
  await page.getByLabel("Kilo, kg").fill("62");
  await choose("Az hareketli");
  await choose("Korumak");
}

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await site.startServer();
});
beforeEach(() => page.setViewportSize({ width: 390, height: 844 }));
afterAll(() => site?.close());

test("rıza: kutular ayrı ve boştur, ikisi de işaretlenmeden ilerlenmez, metin okunup dönülür", async () => {
  await arrive();
  expect(await boxes().count()).toBe(2);
  for (const box of await boxes().all()) expect(await box.isChecked()).toBe(false);
  expect(await next().isDisabled()).toBe(true);
  // Metnin okunduğuna dair bir onay istenmez; ikisi ayrı beyandır.
  expect(await page.locator("main").innerText()).not.toMatch(/okudum|kabul ediyorum/i);
  expect(await decorations(page)).toEqual([]);
  expect(await page.getByRole("navigation").count()).toBe(0);

  await boxes().first().check();
  expect(await next().isDisabled()).toBe(true);
  await boxes().last().check();
  expect(await next().isDisabled()).toBe(false);
  await boxes().first().uncheck();
  expect(await next().isDisabled()).toBe(true);

  await page.getByRole("link", { name: /^Aydınlatma metni/ }).click();
  await heading("Gizlilik");
  await click("Geri");
  await heading("Başlamadan önce");

  // Rızasız hiçbir sayfa açılmaz.
  for (const closed of ["/app", "/app/week", "/app/targets", "/app/history"]) {
    await page.goto(`${appUrl}${closed}`);
    await heading("Başlamadan önce");
    expect(path()).toBe("/app/start");
  }
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Hedeflerin için");
  await click("Şimdilik geç");
  await connectLater();
  // Bitmiş ilk açılış adresiyle de açılmaz.
  await page.goto(`${appUrl}/app/start`);
  await heading("Bugün");
  expect(path()).toBe("/app");
});

test("vazgeçen çıkar; rızası olmayan da verisini indirip hesabını silebilir", async () => {
  await arrive();
  await click("Vazgeç ve çık");
  await heading("Giriş yap");
  await enter(page, `yeni${people}@example.com`);
  await heading("Başlamadan önce");
  await page.getByRole("link", { name: "Hesap’tan" }).click();
  await heading("Hesap");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Verilerimi indir/ }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await page.getByRole("button", { name: "Hesabı sil", exact: true }).waitFor();
});

test("metin değişince yeniden sorulur; açık duran sayfa da oraya gider", async () => {
  await consent();
  await click("Şimdilik geç");
  await connectLater();
  await sql("update consents set notice_version = '2025-01-01'");
  // Kişi başka sayfaya geçmez, yalnızca açık duran sekmeye döner.
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await heading("Metin yenilendi");
  expect(path()).toBe("/app/start");
  expect(await boxes().first().isChecked()).toBe(false);
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Bugün");
});

test("rıza yazılamazsa sayfa söyler, işaretler durur", async () => {
  await arrive();
  for (const box of await boxes().all()) await box.check();
  await page.context().setOffline(true);
  await next().click();
  expect(await page.getByRole("alert").innerText()).toContain("Sunucuya ulaşılamadı");
  await page.context().setOffline(false);
  await next().click();
  await heading("Hedeflerin için");
});

test("profil: eksik ve hatalı bilgi söylenir, hiçbir şey hesaplanmaz; sayfa sayaçsız ve menüsüzdür", async () => {
  await consent();
  expect(await decorations(page)).toEqual([]);
  expect(await page.getByRole("navigation").count()).toBe(0);
  expect(await page.locator("main").innerText()).not.toMatch(/adım|\d\s*\/\s*\d/i);

  await page.getByLabel("Boy, cm").fill("165");
  await click("Hedeflerimi hesapla");
  expect(await page.getByRole("alert").innerText()).toBe("Hesaplamak için eksik: cinsiyet, doğum yılı, kilo, hareket, amaç.");
  await fillProfile();
  await page.getByLabel("Doğum yılı").fill("2012");
  await click("Hedeflerimi hesapla");
  await page.getByText(/^Doğum yılı: .*18/).waitFor();
  expect(await page.getByLabel("Doğum yılı").getAttribute("aria-invalid")).toBe("true");
  expect(await myTargets()).toEqual([]);
});

test("hedefler: ekrandaki her sayı yazılanın kendisidir, çift dokunuş bir kez yazar", async () => {
  await consent();
  await fillProfile();
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  expect(await decorations(page)).toEqual([]);
  // Bu sayılar elle hesaplandı: 10×62 + 6,25×165 − 5×32 − 161 = 1.330,25; ×1,375 = 1.829.
  const text = await page.locator("main").innerText();
  expect(text).toMatch(/1\.829\s*kcal\s*günde, kilonu korumak için/);
  expect(text).toContain("hamilelik ve emzirme için değildir");
  expect(await myTargets()).toEqual([]);

  await page.getByRole("button", { name: /^Öteki 13 hedef/ }).click();
  const shown = await page.locator("main").innerText();
  const start = page.getByRole("button", { name: "Bunlarla başla", exact: true });
  const writes = await requestsDuring(page, async () => {
    await start.dblclick();
    await heading("AI asistanını bağla");
  });
  expect(writes.filter((request) => request.startsWith("PUT"))).toHaveLength(1);

  const written = await myTargets();
  expect(written).toHaveLength(21);
  expect(new Set(written.map(({ valid_from }) => valid_from))).toEqual(new Set(["2000-01-01"]));
  const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
  for (const { nutrient_key, amount } of written) expect(shown, nutrient_key).toMatch(new RegExp(`(^|\\s)${number.format(Number(amount)).replaceAll(".", "\\.")}\\s`));
  expect(Object.fromEntries(written.map(({ nutrient_key, amount }) => [nutrient_key, Number(amount)]))).toMatchObject({ energy: 1829, protein: 99, iron: 18, calcium: 1000, vitamin_d: 15 });
  await connectLater();
  expect(await page.getByRole("link", { name: "Hedeflerini hesapla" }).count()).toBe(0);
});

test("yarıda bırakan kaldığı yerden sürer; geri dönünce yazdıkları durur", async () => {
  await consent();
  await fillProfile();
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  // Kapatıp siteyi yeniden açar: rıza ve profil bir daha sorulmaz.
  await page.goto(`${appUrl}/app`);
  await heading("Hedeflerin hazır");
  await click("Geri");
  await heading("Hedeflerin için");
  expect(await page.getByLabel("Kilo, kg").inputValue()).toBe("62");
  await choose("Vermek");
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  await page.getByText("günde, kilo vermek için").waitFor();
  await page.goBack();
  await heading("Hedeflerin için");
  await page.goForward();
  await heading("Hedeflerin hazır");
  // Bağlama sayfasında bırakan da oradan sürer; hedefler yeniden sorulmaz.
  await click("Bunlarla başla");
  await heading("AI asistanını bağla");
  await page.goto(`${appUrl}/app`);
  await connectLater();
  await page.goto(`${appUrl}/app/start`);
  await heading("Bugün");
});

test("kilosu düşük olan vermek isterse hesap kiloyu korur ve nedenini söyler", async () => {
  await consent();
  await fillProfile();
  await page.getByLabel("Kilo, kg").fill("45");
  await choose("Vermek");
  await click("Hedeflerimi hesapla");
  await page.getByText("günde, kilonu korumak için").waitFor();
  await page.getByText(/Boyuna göre kilon düşük/).waitFor();
});

test("geçen kişi sayfaları hedefsiz kullanır, hedeflerini sonradan hesaplar", async () => {
  await consent();
  await click("Şimdilik geç");
  await connectLater();
  for (const [tab, title] of [["Hafta", "Hafta"], ["Hedefler", "Hedefler"]] as const) {
    await page.getByRole("link", { name: tab, exact: true }).click();
    await heading(title);
    expect(await page.getByRole("alert").count()).toBe(0);
  }
  expect(await page.getByRole("button", { name: /^Profiline göre öneri/ }).count()).toBe(0);
  await page.getByRole("link", { name: "Bugün", exact: true }).click();
  await heading("Bugün");
  await page.getByRole("link", { name: "Hedeflerini hesapla" }).click();
  await heading("Hedeflerin için");
  expect(path()).toBe("/app/calculate");
  await click("Vazgeç");
  await heading("Hedefler");
  await page.getByRole("link", { name: "Hedeflerini hesapla" }).click();
  await fillProfile();
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  await click("Bunlarla başla");
  await heading("Hedefler");
  expect(await myTargets()).toHaveLength(21);
  // Hedefi olan bu sayfayı adresiyle açsa da kendi hedeflerinin üstüne yazdırılmaz.
  await page.goto(`${appUrl}/app/calculate`);
  await heading("Hedefler");
});

test("ilk açılış bitmeden Claude'a bir hedef yazdıran kişinin hedefine dokunulmaz", async () => {
  await consent();
  await sql(`insert into targets (user_id, nutrient_key, amount, type, valid_from) select id, 'protein', 140, 'min', '2026-12-01' from "user" where email = 'yeni${people}@example.com'`);
  await page.goto(`${appUrl}/app`);
  await connectLater();
  expect(await myTargets()).toHaveLength(1);
});

test("hedefler yazılamazsa sayfa söyler, yeniden denenince bir kez yazılır", async () => {
  await consent();
  await fillProfile();
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  await page.context().setOffline(true);
  await click("Bunlarla başla");
  expect(await page.getByRole("alert").innerText()).toContain("Sunucuya ulaşılamadı");
  await page.context().setOffline(false);
  await click("Bunlarla başla");
  await connectLater();
  expect(await myTargets()).toHaveLength(21);
});

test("360 px'te hiçbir sayfa kaymaz; dokunulan her satır en az 48 px'tir", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  const check = async (rows: string) => {
    expect(await slidesSideways(page)).toBe(false);
    for (const row of await page.locator(rows).all()) expect((await row.boundingBox())!.height, await row.innerText()).toBeGreaterThanOrEqual(48);
  };
  await arrive();
  await check("main label, main [href='/privacy'], main button");
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Hedeflerin için");
  await check("main fieldset:has([type=radio]) label, main button");
  await fillProfile();
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  await page.getByRole("button", { name: /^Öteki 13 hedef/ }).click();
  await check("main button, main li");
  await click("Bunlarla başla");
  await heading("AI asistanını bağla");
  await check("main button, main li a");
});

test("yazı iki katına çıkınca 360 px'te sayfalar kaymaz, seçenekler üst üste binmez, yazılan sayı kesilmez", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  const check = async (name: string) => {
    await page.evaluate("document.documentElement.style.fontSize = '200%'");
    expect(await slidesSideways(page), name).toBe(false);
    const cut = await page.evaluate<string[]>(`[...document.querySelectorAll("main h1, main fieldset label, main li, main input:not(.sr-only), main button")]
      .filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.outerHTML.slice(0, 80))`);
    expect(cut, name).toEqual([]);
    // Başlığın bir sözcüğü sığmazsa taşmaz, ortasından bölünür.
    const split = await page.evaluate<string[]>(`[...document.querySelectorAll("main h1")].flatMap((title) => {
      const text = title.firstChild;
      return [...text.data.matchAll(/\\S+/g)].filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1;
      }).map(([word]) => word);
    })`);
    expect(split, name).toEqual([]);
    await page.evaluate("document.documentElement.style.fontSize = ''");
  };
  await arrive();
  await check("rıza");
  for (const box of await boxes().all()) await box.check();
  await next().click();
  await heading("Hedeflerin için");
  await fillProfile();
  await check("profil");
  await click("Hedeflerimi hesapla");
  await heading("Hedeflerin hazır");
  await page.getByRole("button", { name: /^Öteki 13 hedef/ }).click();
  await check("hedefler");
  await click("Bunlarla başla");
  await heading("AI asistanını bağla");
  await check("bağla");
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
