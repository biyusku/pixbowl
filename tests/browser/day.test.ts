import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { THREE_ENTRIES } from "../services/helpers.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const text = () => page.locator("main").innerText();
/** "Bütün besinler" bölümündeki satır. */
const nutrient = (name: string) =>
  page.getByRole("region", { name: "Bütün besinler" }).getByRole("listitem", { name, exact: true });
const bars = (name: string) => nutrient(name).locator("[style*=width]").count();
/** "Bütün besinler" kapalı gelir; satırlar açılınca görünür. */
const showAll = async () => {
  const details = page.getByRole("region", { name: "Bütün besinler" }).locator("details");
  if ((await details.getAttribute("open")) === null) await details.locator("summary").click();
};
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
  if ((await page.getByRole("region", { name: "Bütün besinler" }).count()) > 0) await showAll();
};

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site.databasePath);
});

afterAll(async () => {
  claude?.close();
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
  // Etiket CSS ile büyütülür; innerText büyük harfi döner, kaynaktaki metin olağandır.
  expect(await page.locator("main header").textContent()).toContain("19 Aralık Cumartesi");
  expect(await text()).not.toMatch(/\b0\b/);
});

test("Claude'un yazdığı üç kayıt sayfa öne gelince görünür; sayılar özetle aynıdır", async () => {
  claude.addEntries(...THREE_ENTRIES);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();
  await showAll();
  await shot("gun");

  const headline = (await page.getByRole("region", { name: "Günün özeti" }).textContent()) ?? "";
  expect(headline).toContain("1.095");
  expect(headline).toMatch(/Protein\s*32 g/);
  expect(await nutrient("Sodyum").textContent()).toContain("2.460 mg");

  const format = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 });
  for (const { name, unit, total } of getSummary(claude.db, { date: "2026-12-19" }).nutrients) {
    expect(await nutrient(name).textContent()).toContain(total === null ? "veri yok" : `${format.format(total)} ${unit}`);
  }
});

test("durum yazıyla ve işaretle okunur: aşılan, tutan, eksik; hedefsiz besinin çubuğu yoktur", async () => {
  claude.addEntries({ ...THREE_ENTRIES[0], name: "Takviye", nutrients: { magnesium: 92, zinc: 5.44, calcium: 500, fiber: 10 } } as never);
  await open("/");
  const sodium = await nutrient("Sodyum").textContent();
  expect(sodium).toContain("aşıldı");
  expect(sodium).toContain("sınır 2.300 mg");
  expect(await nutrient("Magnezyum").textContent()).toMatch(/400 mg[\s\S]*%100, hedef 400 mg[\s\S]*tamam/);
  expect(await nutrient("Çinko").textContent()).toMatch(/%49[\s\S]*eksik/);
  expect(await nutrient("Kalsiyum").textContent()).not.toMatch(/eksik|tamam|aşıldı/);
  for (const name of ["Sodyum", "Magnezyum", "Çinko"]) {
    expect(await bars(name)).toBe(1);
    expect(await nutrient(name).locator("[data-mark]").count()).toBe(1);
  }
  expect(await bars("Kalori")).toBe(0);
  expect(await nutrient("Kalori").textContent()).not.toContain("%");

  // Üstteki makrolar da yalnızca çubuğun rengine bırakılmaz.
  // Sahne kartı: ekran okuyucu "Lif, en az 10 g, eksik" okur; gözle ≥ işareti, çubuk ve ▼ eksik görünür.
  const headline = page.getByRole("region", { name: "Günün özeti" });
  expect(await headline.textContent()).toMatch(/Lif\s*en az\s*10 g\s*eksik/);
  expect(await headline.locator("[data-mark]").count()).toBe(1);

  expect(await page.getByRole("region", { name: "Aşılan" }).innerText()).toContain("Sodyum");
  expect(await page.getByRole("region", { name: "Eksik" }).innerText()).toMatch(/Çinko/);

  // Dikkat çekenler tek kartta: etiketi gösterdiği besin sayısını söyler, eksikte en eksik başta gelir.
  const attention = page.getByRole("region", { name: "Dikkat çekenler" });
  const rows = attention.getByRole("listitem");
  expect(await attention.textContent()).toContain(`${await rows.count()} besin`);
  const percents = (await attention.getByRole("region", { name: "Eksik" }).getByRole("listitem").allTextContents()).map(
    (row) => Number(row.match(/%(\d+)/)![1]),
  );
  expect(percents).toEqual([...percents].sort((a, b) => a - b));
});

test("boş ile sıfır ayrıdır; verisi eksik besin bunu belli eder", async () => {
  const iron = nutrient("Demir");
  expect(await iron.textContent()).toContain("veri yok");
  expect(await bars("Demir")).toBe(0);
  expect(await text()).toMatch(/Veri yok: [^\n]*Demir/);

  const magnesium = await nutrient("Magnezyum").textContent();
  expect(magnesium).toContain("en az 400 mg");
  expect(magnesium).toContain("4 kayıttan 2 tanesinde verisi var");

  claude.addEntries({ ...THREE_ENTRIES[0], name: "Su", nutrients: { iron: 0 } } as never);
  await open("/");
  expect(await iron.textContent()).toMatch(/en az 0 mg[\s\S]*%0/);
  expect(await iron.textContent()).not.toContain("veri yok");
});

test("düşük güvenli kayıt işaretlidir, sahne kartı kalorinin ne kadarının tahmin olduğunu söyler", async () => {
  const entry = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name, exact: true });
  expect(await entry("Kabak çekirdeği").textContent()).toMatch(/320 kcal[\s\S]*56 g[\s\S]*tahmin/);
  expect(await entry("Soslu makarna").textContent()).not.toContain("tahmin");
  expect(await entry("Takviye").innerText()).toContain("veri yok");
  expect(await page.getByRole("region", { name: "Günün özeti" }).textContent()).toMatch(/5 kayıt\s*kalorinin %29 kadarı tahmin/);
});

test("kayıtlar öğünlere göredir, saat profilin saat dilimindedir", async () => {
  claude.addEntries({ ...THREE_ENTRIES[0], name: "Menemen", meal: "breakfast", eaten_at: "2026-12-19T06:15:00Z" } as never);
  await open("/");
  const section = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("region", { name });
  expect(await section("Kahvaltı").textContent()).toMatch(/Menemen[\s\S]*09:15/);
  expect(await section("Öğle").innerText()).toContain("Soslu makarna");
  expect(await section("Ara öğün").innerText()).toContain("Kabak çekirdeği");
  expect(await section("Akşam").count()).toBe(0);
});

test("önceki ve sonraki güne geçilir, bugüne dönülür; başlık günün adını, etiket tarihini söyler", async () => {
  claude.addEntries({ ...THREE_ENTRIES[0], name: "Dünkü çorba", eaten_at: "2026-12-18" } as never);
  const heading = (name: string) => page.getByRole("heading", { name, level: 1, exact: true }).waitFor();
  const header = () => page.locator("main header").textContent();
  await page.getByRole("link", { name: "Önceki gün" }).click();
  await heading("Dün");
  expect(await header()).toContain("18 Aralık Cuma");
  expect(await text()).toContain("Dünkü çorba");
  expect(new URL(page.url()).search).toBe("?gun=2026-12-18");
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
  await open("/?gun=2026-02-30");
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
  expect(new URL(page.url()).pathname).toBe("/");
  expect(site.pageErrors).toEqual([]);
  await page.unroute("**/api/**");
});

test("hedefi hiç olmayan kullanıcı toplamları görür, durum ve çubuk görmez", async () => {
  const keys = getSummary(claude.db).nutrients.map(({ key }) => key);
  setTargets(claude.db, { actor: "claude" }, {
    targets: keys.map((nutrient_key) => ({ nutrient_key, amount: null, type: "min" as const, valid_from: "2026-12-18" })),
  });
  await open("/?gun=2026-12-18");
  expect(await nutrient("Sodyum").textContent()).toContain("2.400 mg");
  expect(await text()).not.toMatch(/eksik|tamam|aşıldı|hedef|sınır|%/i);
  expect(await page.locator("main [style*=width]").count()).toBe(0);
  expect(await page.getByRole("region", { name: "Dikkat çekenler" }).count()).toBe(0);
});

test("gün sayfasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
