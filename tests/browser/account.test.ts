import pg from "pg";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import type { Person } from "../google.ts";
import { DENIZ, openSite, type Site } from "./site.ts";

// Hesap sayfası (docs/parca-5b.md): kim olduğu, verisini indirme, çıkış ve silme.

let site: Site;
let page: Page;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start();
});
afterAll(() => site?.close());

const LINDA = { sub: "1002", email: "linda@example.com", name: "Linda Kaya" };
const dialog = () => page.getByRole("dialog", { name: "Hesabı sil" });
const askToDelete = () => page.getByRole("button", { name: "Hesabı sil", exact: true }).click();
const finalButton = () => dialog().getByRole("button", { name: "Hesabı kalıcı olarak sil" });
const google = () => page.getByRole("button", { name: "Google ile devam et" });
async function query<Row extends pg.QueryResultRow>(text: string) {
  const client = new pg.Client({ connectionString: site.databaseUrl });
  await client.connect();
  const { rows } = await client.query<Row>(text);
  await client.end();
  return rows;
}
const emails = async () => (await query<{ email: string }>('select email from "user" order by email')).map(({ email }) => email);
const ageSessions = () => query("update session set created_at = created_at - interval '25 hours'");
async function signIn(person: Person) {
  site.chooseInGoogle(person);
  await page.goto(`${site.appUrl}/giris`);
  await google().click();
  await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
}

const main = () => page.locator("main");
async function openAccount() {
  await page.goto(`${site.appUrl}/hesap`);
  await main().getByText("@").first().waitFor();
}

test("ad ve e-posta en üsttedir; adı olmayan hesapta yalnızca e-posta görünür", async () => {
  await openAccount();
  expect(await main().innerText()).toMatch(/^Hesap\s+Deniz Yılmaz\s+deniz@example\.com\s+Geçmiş/);
  expect(await decorations(page)).toEqual([]);
  // Google'da adı boş, e-postası uzun olan kişi.
  const email = `${"uzun.bir.ad".repeat(5)}@example.com`;
  site.chooseInGoogle({ sub: "4001", email, name: "" });
  await page.goto(`${site.appUrl}/giris`);
  await page.getByRole("button", { name: "Google ile devam et" }).click();
  await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
  await page.setViewportSize({ width: 360, height: 780 });
  await openAccount();
  expect((await main().innerText()).split(/\s+/).slice(0, 3)).toEqual(["Hesap", email, "Geçmiş"]);
  expect(await page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")).toBe(true);
});

test("verilerimi indir: tarihli tek dosya, sayfadan ayrılmadan; bağlantı yoksa söylenir ve yeniden denenir", async () => {
  await openAccount();
  const button = page.getByRole("button", { name: /^Verilerimi indir/ });
  await page.context().setOffline(true);
  await button.click();
  await main().getByText("Sunucuya ulaşılamadı.").last().waitFor();
  await page.context().setOffline(false);
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(file.suggestedFilename()).toMatch(/^beslenme-\d{4}-\d\d-\d\d\.json$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(JSON.parse(text)).toMatchObject({ format_version: 1, entries: [], profile: { time_zone: "Europe/Istanbul" } });
  // Düz metin olarak da okunur: Türkçe harfler kaçışsız, satırlar ayrı.
  expect(text).toContain('\n{"key":"energy","name":"Kalori","unit":"kcal"}');
  expect(new URL(page.url()).pathname).toBe("/hesap");
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("hesabı sil: pencere hesabı söyler, vazgeçilir; silinince giriş sayfasına dönülür ve hesap kalmaz", async () => {
  await signIn(DENIZ);
  await openAccount();
  await askToDelete();
  expect(await dialog().locator("p").first().innerText()).toBe(
    "deniz@example.com hesabındaki kayıtlar, besinler, hedefler ve geçmiş silinir, Claude’un erişimi kapanır. Bu işlem geri alınamaz.",
  );
  // Enter'a yanlışlıkla basan silmesin: odak kapatma düğmesindedir.
  expect(await page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("Kapat");
  const [file] = await Promise.all([page.waitForEvent("download"), dialog().getByRole("button", { name: "Önce verilerimi indir" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^beslenme-/);
  await dialog().getByRole("button", { name: "Vazgeç" }).click();
  await dialog().waitFor({ state: "detached" });
  expect(await emails()).toContain(DENIZ.email);

  await askToDelete();
  await page.context().setOffline(true);
  await finalButton().click();
  expect(await dialog().getByRole("alert").innerText()).toBe("Sunucuya ulaşılamadı.");
  await page.context().setOffline(false);
  await finalButton().click();
  await page.waitForURL("**/giris");
  expect(await page.getByRole("status").innerText()).toBe("Hesabın silindi.");
  expect(await emails()).not.toContain(DENIZ.email);
  await page.reload();
  await google().waitFor();
  expect(await page.getByRole("status").count()).toBe(0);
  await page.goto(`${site.appUrl}/hesap`);
  await page.waitForURL("**/giris");
});

test("eski oturumda önce yeniden giriş istenir, sonra pencereye dönülür; vazgeçilirse nedeni söylenir", async () => {
  await signIn(DENIZ);
  await ageSessions();
  await openAccount();
  await askToDelete();
  expect(await finalButton().count()).toBe(0);
  site.chooseInGoogle(null);
  const [toGoogle] = await Promise.all([page.waitForRequest("https://accounts.google.com/**"), google().click()]);
  expect(new URL(toGoogle.url()).searchParams.get("login_hint")).toBe(DENIZ.email);
  expect(await dialog().getByRole("alert").innerText()).toMatch(/^Google’da vazgeçtin/);
  expect(page.url()).toBe(`${site.appUrl}/hesap`);

  site.chooseInGoogle(DENIZ);
  await google().click();
  await finalButton().waitFor();
  expect(page.url()).toBe(`${site.appUrl}/hesap`);
  expect(await dialog().innerText()).toContain(DENIZ.email);
  // Yenilenen sayfa pencereyi kendiliğinden açmaz.
  await page.reload();
  await main().getByText(DENIZ.email).waitFor();
  expect(await dialog().count()).toBe(0);
  expect(await emails()).toContain(DENIZ.email);
});

test("yeniden girişte başka hesap seçilirse pencere açılmaz, iki hesap da durur", async () => {
  await signIn(DENIZ);
  await ageSessions();
  await openAccount();
  await askToDelete();
  site.chooseInGoogle(LINDA);
  await google().click();
  await page.getByRole("alert").waitFor();
  expect(await page.getByRole("alert").innerText()).toBe(
    "Hiçbir şey silinmedi. Google’da linda@example.com hesabını seçtin; deniz@example.com hesabını silmek için çıkış yapıp onunla gir.",
  );
  expect(await dialog().count()).toBe(0);
  expect(await emails()).toEqual(expect.arrayContaining([DENIZ.email, LINDA.email]));
});

test("pencere açıkken başka sekmede hesap değişirse silinmez ve söylenir", async () => {
  await signIn(DENIZ);
  await openAccount();
  await askToDelete();
  const other = await page.context().newPage();
  site.chooseInGoogle(LINDA);
  await other.goto(`${site.appUrl}/giris`);
  await other.getByRole("button", { name: "Google ile devam et" }).click();
  await other.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
  await other.close();
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await main().getByText(LINDA.email).waitFor();
  expect(await dialog().innerText()).toContain(DENIZ.email);
  await finalButton().click();
  expect(await dialog().getByRole("alert").innerText()).toBe("Artık başka bir hesaptasın. Hiçbir şey silinmedi; sayfayı yenile.");
  expect(await emails()).toEqual(expect.arrayContaining([DENIZ.email, LINDA.email]));
});

test("silme penceresi klavyeyle gezilir, 360 px'te uzun e-postayla da taşmaz; Escape kapatır ve odak satıra döner", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn({ sub: "4002", email: `${"uzunbirad".repeat(6)}@example.com` });
  await openAccount();
  await page.getByRole("button", { name: "Hesabı sil", exact: true }).focus();
  await page.keyboard.press("Enter");
  await finalButton().waitFor();
  expect(await slidesSideways(page)).toBe(false);
  expect(await tabStops(page, 3)).toEqual(["Önce verilerimi indir", "Hesabı kalıcı olarak sil", "Vazgeç"]);
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });
  expect(await page.evaluate("document.activeElement.innerText")).toBe("Hesabı sil");

  await ageSessions();
  await openAccount();
  await askToDelete();
  await dialog().getByRole("button", { name: "Google ile devam et" }).waitFor();
  expect(await slidesSideways(page)).toBe(false);
  expect(await tabStops(page, 2)).toEqual(["Google ile devam et", "Vazgeç"]);
  await page.setViewportSize({ width: 390, height: 844 });
});

test("bağlantı yokken çıkış yapılamadığı söylenir", async () => {
  await openAccount();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  expect(await page.getByRole("alert").last().innerText()).toBe("Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await page.waitForURL(`${site.appUrl}/giris`);
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
