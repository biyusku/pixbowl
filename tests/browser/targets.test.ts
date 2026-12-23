import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { getTargets, setTargets } from "../../src/server/services/targets.ts";
import { inkOf } from "./ink.ts";
import { asClaude } from "./sample.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// Hedefler sayfası ve hedef penceresi (docs/parca-4c.md, "Hedefler ve profil sayfası"; ölçüt 5, 6, 9, 14, 20, 23).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";

const dialog = () => page.getByRole("dialog");
const row = (name: string) => page.locator("main").getByRole("button", { name: new RegExp(`^${name.replace(/[()+]/g, "\\$&")}`) });
const scene = () => page.getByRole("region", { name: "Günlük hedefler" });
const targetOf = async (key: string) => (await getTargets(claude.me, {}, NOW)).targets.find((item) => item.key === key)?.target;
const open = async (path = "/hedefler") => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};
const save = () => dialog().getByRole("button", { name: "Kaydet" }).click();
const closed = () => dialog().waitFor({ state: "detached" });

const seed = (...targets: Parameters<typeof setTargets>[2]["targets"]) => setTargets(claude.me, { actor: "claude" }, { targets });

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: NOW.toISOString() });
  claude = asClaude(site.databaseUrl);
  await addSampleDay(claude, TODAY);
  await addSampleDay(claude, "2026-12-18");
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

// Tohum hedefler kalır, testlerin koydukları silinir.
beforeEach(async () => {
  await claude.me.db.$client.query("delete from targets where valid_from <> '2000-01-01'");
  await seed({ nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" }, { nutrient_key: "carbs", amount: 290, type: "around", valid_from: "2026-12-10" });
});

test("sayfa kalori hedefini ve tamam aralığını, makroları ve öteki hedefleri sunucudan geldiği gibi gösterir", async () => {
  await open();
  const text = await scene().innerText();
  expect(text).toMatch(/2\.400\s*kcal/);
  expect(text).toContain("2.160 ile 2.640 arası tamam sayılır");
  expect(text).toMatch(/Karb\.\s*Karbonhidrat\s*290 g\s*yaklaşık/);
  const format = new Intl.NumberFormat("tr-TR");
  const others = (await getTargets(claude.me, {}, NOW)).targets.filter(({ group }) => group !== "macro");
  const rows = page.getByRole("region", { name: "Diğer hedefler" }).getByRole("listitem");
  expect(await rows.count()).toBe(others.length);
  for (const { name, unit, target } of others) {
    const type = target && { min: "en az", max: "en çok", around: "yaklaşık" }[target.type];
    const expected = target ? `${name}${type}${format.format(target.amount)} ${unit}` : `${name}Hedef koy`;
    expect(await row(name).textContent()).toBe(expected);
  }
  // Bu üçü hedefsiz gelir ve sayfa değer önermez.
  for (const name of ["Su", "Eklenmiş şeker", "Doymuş yağ"]) expect(await row(name).textContent(), name).toContain("Hedef koy");
});

test("kalori hedefi yoksa kart bunu söyler, sayı uydurmaz; oradan hedef konur", async () => {
  await claude.me.db.$client.query("delete from targets where nutrient_key in ('energy', 'carbs')");
  await open();
  expect(await scene().innerText()).toContain("Kalori hedefi yok");
  expect(await scene().innerText()).not.toMatch(/kcal|tamam sayılır/);
  await scene().getByRole("button", { name: /Kalori hedefi yok/ }).click();
  expect(await dialog().getByLabel("Günde kaç kcal").inputValue()).toBe("");
  expect(await dialog().getByRole("radio", { checked: true }).count()).toBe(0);
  await dialog().getByLabel("Günde kaç kcal").fill("2000");
  await dialog().getByText("Yaklaşık", { exact: true }).click();
  await save();
  await closed();
  expect(await scene().innerText()).toContain("1.800 ile 2.200 arası tamam sayılır");
});

test("bugünden başlayan değişiklik dünü değiştirmez; Bugün sayfası yenilenmeden yeni hedefi gösterir", async () => {
  await open("/");
  await page.getByRole("region", { name: "Günün özeti" }).getByText("2.400 kcal hedefin").waitFor();
  await page.getByRole("navigation").getByRole("link", { name: "Hedefler" }).click();
  await scene().getByRole("button", { name: /^Kalori hedefi/ }).click();
  expect(await dialog().getByLabel("Günde kaç kcal").inputValue()).toBe("2400");
  expect(await dialog().getByLabel("Başlangıç").inputValue()).toBe(TODAY);
  await dialog().getByLabel("Günde kaç kcal").fill("1800");
  await save();
  await page.getByRole("status").getByText("Kalori: yaklaşık 1.800 kcal, bugünden itibaren").waitFor();
  expect(await scene().innerText()).toMatch(/1\.800\s*kcal/);

  await page.getByRole("navigation").getByRole("link", { name: "Bugün" }).click();
  await page.getByRole("region", { name: "Günün özeti" }).getByText("1.800 kcal hedefin").waitFor();
  await page.getByRole("link", { name: "Önceki gün" }).click();
  await page.getByRole("region", { name: "Günün özeti" }).getByText("2.400 kcal hedefin").waitFor();
  expect((await getSummary(claude.me, { date: "2026-12-18" })).nutrients.find(({ key }) => key === "energy")?.target?.amount).toBe(2400);

  // Yazan kullanıcının kendisidir; Claude'un okuduğu yerden hemen görünür.
  expect(await targetOf("energy")).toEqual({ amount: 1800, type: "around", valid_from: TODAY });
  expect((await listChanges(claude.me, { limit: 1 })).changes[0]).toMatchObject({ actor: "manual", entity: "target", entity_id: "energy" });
});

test("türlerin ne demek olduğu seçerken okunur; hiç hedefi olmamış besinde tür seçilmeden yazılmaz", async () => {
  await open();
  await row("Su").click();
  const text = await dialog().innerText();
  for (const meaning of ["Ulaşılacak hedef", "Aşılmayacak üst sınır", "Hedefin %90–110 arası tamam sayılır"]) {
    expect(text.toLocaleLowerCase("tr")).toContain(meaning.toLocaleLowerCase("tr"));
  }
  await dialog().getByLabel("Günde kaç ml").fill("2500");
  await save();
  await dialog().getByText("Seçeneklerden birini seç.").waitFor();
  expect(await targetOf("water")).toBeNull();
  await dialog().getByText("En az", { exact: true }).click();
  await save();
  await closed();
  expect(await row("Su").textContent()).toBe("Suen az2.500 ml");
  // Odak, pencereyi açan satıra döner.
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Suen az2.500 ml");
});

test("boş kutu hedefi kaldırmaz, 1.250 sorulur, virgül ondalıktır; girilenler hatada kaybolmaz", async () => {
  await open();
  await row("Demir").click();
  const amount = dialog().getByLabel("Günde kaç mg");
  await amount.fill("");
  await save();
  await dialog().getByText("Boş bırakılamaz.").waitFor();
  await amount.fill("1.250");
  const asked = await requestsDuring(page, async () => {
    await save();
    await dialog().getByText(/iki türlü okunabilir/).waitFor();
  });
  expect(asked).toEqual([]);
  await amount.fill("0");
  await save();
  await dialog().getByText("Sıfırdan büyük bir sayı yaz.").waitFor();
  expect(await amount.inputValue()).toBe("0");
  expect((await targetOf("iron"))?.valid_from).toBe("2000-01-01");
  await amount.fill("12,5");
  await save();
  await closed();
  expect(await targetOf("iron")).toMatchObject({ amount: 12.5, valid_from: TODAY });
});

test("geçmiş gün seçilince etkisi kaydetmeden önce yazar ve yazılan gerçekleşenle aynıdır", async () => {
  await seed({ nutrient_key: "sodium", amount: 2100, type: "max", valid_from: "2026-12-17" });
  const sodium = async (date: string) => (await getSummary(claude.me, { date }, NOW)).nutrients.find(({ key }) => key === "sodium")?.target?.amount;
  await open();
  await row("Sodyum").click();
  await dialog().getByText("Geçmiş", { exact: true }).waitFor();
  expect(await dialog().innerText()).not.toMatch(/değişir|başlar|yerine geçer/);
  await dialog().getByLabel("Günde kaç mg").fill("2000");
  // Sonraki satır (17 Aralık) olduğu için yalnızca aradaki günler değişir.
  await dialog().getByLabel("Başlangıç").fill("2026-12-14");
  await dialog().getByText("Yalnızca 14 Aralık’tan 16 Aralık’a kadar (o gün dahil) günlerin özeti bu hedefe göre değişir.").waitFor();
  expect(await dialog().innerText()).toContain("17 Aralık’ta başlayan hedef (en çok 2.100 mg) yerinde kalır.");
  await save();
  await page.getByRole("status").getByText("Sodyum: en çok 2.000 mg, 14 Aralık’tan itibaren").waitFor();
  expect(await Promise.all(["2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17", TODAY].map(sodium))).toEqual([2300, 2000, 2000, 2100, 2100]);

  // Sonrasında başka satır olmayan besinde bugüne kadarki günlerin hepsi.
  await row("Kafein").click();
  await dialog().getByLabel("Günde kaç mg").fill("300");
  await dialog().getByLabel("Başlangıç").fill("2026-12-15");
  await dialog().getByText("15 Aralık’tan bugüne kadarki günlerin özeti de bu hedefe göre değişir.").waitFor();
  await page.keyboard.press("Escape");
  await closed();
});

test("ileri tarihli hedef bugünkünü değiştirmez, pencerede \"henüz başlamadı\" diye görünür", async () => {
  await open();
  await row("Kalsiyum").click();
  await dialog().getByLabel("Günde kaç mg").fill("1200");
  await dialog().getByLabel("Başlangıç").fill("2026-12-25");
  await dialog().getByText("Bu hedef 25 Aralık’ta başlar; o güne kadar bir şey değişmez.").waitFor();
  await save();
  await page.getByRole("status").getByText("Kalsiyum: en az 1.200 mg, 25 Aralık’tan itibaren").waitFor();
  expect(await row("Kalsiyum").textContent()).toContain("1.000 mg");
  await row("Kalsiyum").click();
  const past = dialog().getByRole("region", { name: "Geçmiş" }).getByRole("listitem");
  await past.first().waitFor();
  expect(await past.allTextContents()).toEqual(["25 Aralık’tan itibaren, henüz başlamadıen az 1.200 mg", "başlangıçtan berien az 1.000 mg"]);
});

test("kaldırılan hedef listede hedefsizdir, Bugün'de çubuğu kalmaz, geçmişte durur", async () => {
  await open("/");
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  const sodium = page.getByRole("region", { name: "Tüm besinler" }).getByRole("listitem", { name: "Sodyum" });
  expect(await sodium.textContent()).toContain("sınır 2.300 mg");
  await page.getByRole("navigation").getByRole("link", { name: "Hedefler" }).click();
  await row("Sodyum").click();
  // Kaldırmak ayrı bir adımdır; vazgeçilince form olduğu gibi durur.
  await dialog().getByLabel("Günde kaç mg").fill("2000");
  await dialog().getByRole("button", { name: "Hedefi kaldır" }).click();
  await dialog().getByText("Seçtiğin günden başlayarak Sodyum için hedef olmaz. Önceki günler ve geçmiş kalır.").waitFor();
  await dialog().getByRole("button", { name: "Vazgeç" }).click();
  expect(await dialog().getByLabel("Günde kaç mg").inputValue()).toBe("2000");
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Hedefi kaldır");
  await page.keyboard.press("Enter");
  await dialog().getByRole("button", { name: "Hedefi kaldır" }).click();
  await page.getByRole("status").getByText("Sodyum: hedef kaldırıldı, bugünden itibaren").waitFor();
  expect(await row("Sodyum").textContent()).toBe("SodyumHedef koy");
  expect(await targetOf("sodium")).toBeNull();
  expect((await getSummary(claude.me, { date: "2026-12-18" }, NOW)).nutrients.find(({ key }) => key === "sodium")?.target?.amount).toBe(2300);

  await row("Sodyum").click();
  const past = dialog().getByRole("region", { name: "Geçmiş" }).getByRole("listitem");
  await past.first().waitFor();
  expect(await past.allTextContents()).toEqual(["19 Aralık’tan berihedefsiz", "18 Aralık’a kadaren çok 2.300 mg"]);
  // Kaldırılmış hedef yeniden kaldırılmaz.
  expect(await dialog().getByRole("button", { name: "Hedefi kaldır" }).count()).toBe(0);
  await page.keyboard.press("Escape");
  await closed();

  await page.getByRole("navigation").getByRole("link", { name: "Bugün" }).click();
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  expect(await sodium.textContent()).not.toMatch(/sınır|%/);
});

test("geçmiş okunamazsa kaydedilmez, nedeni yazar; yeniden denenince yazılanlar durur", async () => {
  await page.route("**/history", (route) => route.abort());
  await open();
  await row("Demir").click();
  await dialog().getByLabel("Günde kaç mg").fill("12");
  await dialog().getByText(/neyin değişeceği bilinmeden kaydedilmez/).waitFor();
  expect(await dialog().getByRole("button", { name: "Kaydet" }).isDisabled()).toBe(true);
  await page.unroute("**/history");
  await dialog().getByRole("button", { name: "Yeniden dene" }).click();
  await save();
  await closed();
  expect((await targetOf("iron"))?.amount).toBe(12);
});

test("çift dokunma ve kopan bağlantıdan sonra yeniden deneme tek işlem yazar", async () => {
  const count = async () => (await listChanges(claude.me, { entity: "target", entity_id: "zinc" })).changes.length;
  const before = await count();
  await open();
  await row("Çinko").click();
  await dialog().getByLabel("Günde kaç mg").fill("13");
  const keys: (string | undefined)[] = [];
  page.on("request", (request) => request.method() === "PUT" && keys.push(request.headers()["idempotency-key"]));
  // Yazılır ama yanıtı gelmez.
  await page.route("**/api/targets", async (route) => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await save();
  await dialog().getByText(/Sunucuya ulaşılamadı/).waitFor();
  await dialog().getByRole("button", { name: "Kaydet" }).dblclick();
  await closed();
  expect(await count() - before).toBe(1);
  // Yeniden deneme bir kez ve ilk isteğin kimliğiyle gider: sunucu onu tanır.
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(keys[0]).toBeTruthy();
});

for (const width of [390, 360]) {
  test(`${width} px: sahnenin her yazısı görselin en açık bölgesinde okunur, koyuluğun kenarı yoktur, beş haneli hedef sığar`, async () => {
    await page.setViewportSize({ width, height: 844 });
    const ink = inkOf(page, "Günlük hedefler");
    const check = async (state: string, least = 13) => {
      await open();
      await page.evaluate("document.fonts.ready");
      expect(await ink.unreadable(least), state).toEqual([]);
      expect(await ink.overflowing(), state).toEqual([]);
      expect(await ink.shadeEdges(), state).toEqual([]);
    };
    await check("olağan");
    await seed(
      { nutrient_key: "energy", amount: 12345, type: "min", valid_from: TODAY },
      { nutrient_key: "protein", amount: 1234, type: "max", valid_from: TODAY },
    );
    await check("beş haneli");
    await claude.me.db.$client.query("delete from targets where nutrient_key in ('energy', 'carbs')");
    await check("hedefsiz", 10);
    await page.setViewportSize({ width: 390, height: 844 });
  });
}

test("görsel yüklenmezse yazı gece zemininde okunur; kartın beş düğmesi 48 px'ten alçak değildir", async () => {
  await page.route("**/sahne-safak*.png", (route) => route.abort());
  await open();
  expect(await inkOf(page, "Günlük hedefler").unreadable(13)).toEqual([]);
  await page.unroute("**/sahne-safak*.png");
  const buttons = await scene().getByRole("button").all();
  expect(buttons).toHaveLength(5);
  for (const button of [...buttons, ...(await page.getByRole("region", { name: "Diğer hedefler" }).getByRole("button").all())]) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
});

test("sayfa açılamazsa söyler ve yeniden dener", async () => {
  await page.route("**/api/targets", (route) => route.abort());
  await open();
  await page.getByRole("heading", { name: "Hedefler açılamadı" }).waitFor();
  await page.unroute("**/api/targets");
  await page.getByRole("button", { name: "Yeniden dene" }).click();
  await scene().waitFor();
});

test("hedefler sayfasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
