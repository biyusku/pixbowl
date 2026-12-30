import pg from "pg";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, onTestFinished, test } from "vitest";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import { DENIZ, enter, openSite, PASSWORD, type Person, type Site } from "./site.ts";

// Hesap sayfası (docs/parca-5b.md): kim olduğu, verisini indirme, parola değiştirme, çıkış ve silme.

let site: Site;
let page: Page;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start();
});
afterAll(() => site?.close());

const LINDA = { key: "1002", email: "linda@example.com" };
const dialog = () => page.getByRole("dialog", { name: "Hesabı sil" });
const askToDelete = () => page.getByRole("button", { name: "Hesabı sil", exact: true }).click();
const finalButton = () => dialog().getByRole("button", { name: "Hesabı kalıcı olarak sil" });
const password = (label = "Parola") => page.getByRole("dialog").getByLabel(label, { exact: true });
async function query<Row extends pg.QueryResultRow>(text: string) {
  const client = new pg.Client({ connectionString: site.databaseUrl });
  await client.connect();
  const { rows } = await client.query<Row>(text);
  await client.end();
  return rows;
}
const emails = async () => (await query<{ email: string }>('select email from "user" order by email')).map(({ email }) => email);
async function signIn(person: Person) {
  await site.addAccount(person);
  await page.goto(`${site.appUrl}/app/login`);
  await enter(page, person.email);
  await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
}

const main = () => page.locator("main");
async function openAccount() {
  await page.goto(`${site.appUrl}/app/account`);
  await main().getByText("@").first().waitFor();
}

test("e-posta en üsttedir, uzunu da taşmaz", async () => {
  await openAccount();
  expect(await main().innerText()).toMatch(/^Hesap\s+deniz@example\.com\s+Geçmiş/);
  expect(await decorations(page)).toEqual([]);
  const email = `${"uzun.bir.ad".repeat(5)}@example.com`;
  await signIn({ key: "4001", email });
  await page.setViewportSize({ width: 360, height: 780 });
  await openAccount();
  expect((await main().innerText()).split(/\s+/).slice(0, 3)).toEqual(["Hesap", email, "Geçmiş"]);
  expect(await slidesSideways(page)).toBe(false);
});

test("verilerimi indir: tarihli tek dosya, sayfadan ayrılmadan; bağlantı yoksa söylenir ve yeniden denenir", async () => {
  await openAccount();
  const button = page.getByRole("button", { name: /^Verilerimi indir/ });
  await page.context().setOffline(true);
  await button.click();
  await main().getByText("Sunucuya ulaşılamadı.").last().waitFor();
  await page.context().setOffline(false);
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(file.suggestedFilename()).toMatch(/^pixbowl-\d{4}-\d\d-\d\d\.json$/);
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString();
  expect(JSON.parse(text)).toMatchObject({ format_version: 1, entries: [], profile: { time_zone: "Europe/Istanbul" } });
  // Düz metin olarak da okunur: Türkçe harfler kaçışsız, satırlar ayrı.
  expect(text).toContain('\n{"key":"energy","name":"Kalori","unit":"kcal"}');
  expect(new URL(page.url()).pathname).toBe("/app/account");
  expect(await page.getByRole("alert").count()).toBe(0);
});

test("hesabı sil: pencere hesabı söyler, vazgeçilir; silinince giriş sayfasına dönülür ve hesap kalmaz", async () => {
  await signIn(DENIZ);
  await openAccount();
  await askToDelete();
  expect(await dialog().locator("p").first().innerText()).toBe(
    "deniz@example.com hesabındaki kayıtlar, besinler, hedefler ve geçmiş siteden hemen silinir, AI asistanının erişimi kapanır. Bu işlem geri alınamaz.",
  );
  // Enter'a yanlışlıkla basan silmesin: odak kapatma düğmesindedir.
  expect(await page.evaluate("document.activeElement.getAttribute('aria-label')")).toBe("Kapat");
  const [file] = await Promise.all([page.waitForEvent("download"), dialog().getByRole("button", { name: "Önce verilerimi indir" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^pixbowl-/);
  await dialog().getByRole("button", { name: "Vazgeç" }).click();
  await dialog().waitFor({ state: "detached" });
  expect(await emails()).toContain(DENIZ.email);

  await askToDelete();
  await page.context().setOffline(true);
  await password().fill("yanlış parola");
  await finalButton().click();
  expect(await dialog().getByRole("alert").innerText()).toBe("Sunucuya ulaşılamadı. Bağlantını denetleyip yeniden dene.");
  await page.context().setOffline(false);
  await finalButton().click();
  await dialog().getByText("Parola yanlış.").waitFor();
  expect(await page.evaluate("document.activeElement.innerText")).toBe("Parola yanlış.");
  expect(await password().inputValue()).toBe("yanlış parola");
  expect(await emails()).toContain(DENIZ.email);
  await password().fill(PASSWORD);
  await page.keyboard.press("Enter");
  await page.waitForURL("**/app/login");
  expect(await page.getByRole("status").innerText()).toBe("Hesabın silindi.");
  expect(await emails()).not.toContain(DENIZ.email);
  await page.reload();
  await page.getByRole("heading", { name: "Giriş yap" }).waitFor();
  expect(await page.getByRole("status").count()).toBe(0);
  await page.goto(`${site.appUrl}/app/account`);
  await page.waitForURL("**/app/login");
});

const change = () => page.getByRole("dialog", { name: "Parolayı değiştir" });
async function changePassword(current: string, next: string) {
  await password("Şimdiki parola").fill(current);
  await password("Yeni parola").fill(next);
  await change().getByRole("button", { name: "Parolayı değiştir" }).click();
}

test("parolayı değiştir: öteki cihaz kapanır, burası açık kalır; eskisiyle girilemez, yenisiyle girilir", async () => {
  const person = { key: "4003", email: "degistiren@example.com" };
  await signIn(person);
  const laptop = await page.context().browser()!.newContext();
  onTestFinished(() => laptop.close());
  const far = await laptop.newPage();
  await far.goto(`${site.appUrl}/app/login`);
  await enter(far, person.email);
  await far.getByRole("heading", { name: "Bugün", exact: true }).waitFor();

  await openAccount();
  const row = page.getByRole("button", { name: /^Parolayı değiştir/ });
  await row.click();
  expect(await change().locator("p").first().innerText()).toBe("Öteki cihazlardaki oturumların kapanır, burada açık kalırsın. AI asistanının bağlantısı sürer.");
  expect(await page.evaluate("document.activeElement.name")).toBe("current_password");
  await changePassword("yanlış parola", "yepyeni bir parola");
  await change().getByText("Parola yanlış.").waitFor();
  expect([await password("Şimdiki parola").inputValue(), await password("Yeni parola").inputValue()]).toEqual(["yanlış parola", "yepyeni bir parola"]);
  await changePassword(PASSWORD, "12345678");
  await change().getByText(/^Bu parola çok yaygın/).waitFor();
  expect(await password("Yeni parola").getAttribute("aria-invalid")).toBe("true");
  await changePassword(PASSWORD, "yepyeni bir parola");
  await page.getByRole("status").getByText("Parolan değişti.").waitFor();
  expect(await change().count()).toBe(0);

  await page.reload();
  await main().getByText(person.email).waitFor();
  await far.reload();
  await far.getByRole("heading", { name: "Giriş yap" }).waitFor();
  await enter(far, person.email);
  await far.getByText("E-posta ya da parola yanlış.").waitFor();
  await enter(far, person.email, { password: "yepyeni bir parola" });
  await far.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
});

test("oturum o arada kapandıysa parola penceresi de silme penceresi de girişe götürür", async () => {
  for (const [open, send] of [
    [() => page.getByRole("button", { name: /^Parolayı değiştir/ }).click(), () => changePassword(PASSWORD, "yepyeni bir parola")],
    [askToDelete, async () => { await password().fill(PASSWORD); await finalButton().click(); }],
  ] as const) {
    await signIn(DENIZ);
    await openAccount();
    await open();
    // Betik yüklenmeden gönderilirse parola adrese yazılmasın.
    expect(await page.getByRole("dialog").locator("form").getAttribute("method")).toBe("post");
    await page.context().clearCookies();
    await send();
    await page.getByRole("heading", { name: "Giriş yap" }).waitFor();
  }
});

test("parola penceresi 360 px'te ve iki kat yazıda taşmaz, klavyeyle gezilir", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(DENIZ);
  await openAccount();
  await page.getByRole("button", { name: /^Parolayı değiştir/ }).click();
  await change().waitFor();
  expect((await tabStops(page, 4)).map((stop) => stop.replace(" (odağı görünmüyor)", ""))).toEqual(["Şimdiki parola: Göster", "", "Yeni parola: Göster", "Parolayı değiştir"]);
  expect(await decorations(page)).toEqual([]);
  await page.evaluate("document.documentElement.style.fontSize = '200%'");
  expect(await slidesSideways(page)).toBe(false);
  await page.keyboard.press("Escape");
  await change().waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
});

test("pencere açıkken başka sekmede hesap değişirse silinmez ve söylenir", async () => {
  await signIn(DENIZ);
  await openAccount();
  await askToDelete();
  const other = await page.context().newPage();
  await site.addAccount(LINDA);
  await other.goto(`${site.appUrl}/app/login`);
  await enter(other, LINDA.email);
  await other.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
  await other.close();
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await main().getByText(LINDA.email).waitFor();
  expect(await dialog().innerText()).toContain(DENIZ.email);
  await password().fill(PASSWORD);
  await finalButton().click();
  expect(await dialog().getByRole("alert").innerText()).toBe("Artık başka bir hesaptasın. Hiçbir şey değişmedi; sayfayı yenile.");
  expect(await emails()).toEqual(expect.arrayContaining([DENIZ.email, LINDA.email]));
});

test("silme penceresi klavyeyle gezilir, 360 px'te uzun e-postayla da taşmaz; Escape kapatır ve odak satıra döner", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn({ key: "4002", email: `${"uzunbirad".repeat(6)}@example.com` });
  await openAccount();
  await page.getByRole("button", { name: "Hesabı sil", exact: true }).focus();
  await page.keyboard.press("Enter");
  await finalButton().waitFor();
  expect(await slidesSideways(page)).toBe(false);
  expect((await tabStops(page, 5)).map((stop) => stop.replace(" (odağı görünmüyor)", ""))).toEqual(["Önce verilerimi indir", "", "Parola: Göster", "Hesabı kalıcı olarak sil", "Vazgeç"]);
  await page.keyboard.press("Escape");
  await dialog().waitFor({ state: "detached" });
  expect(await page.evaluate("document.activeElement.innerText")).toBe("Hesabı sil");
  await page.setViewportSize({ width: 390, height: 844 });
});

test("bağlantı yokken çıkış yapılamadığı söylenir", async () => {
  await openAccount();
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  expect(await page.getByRole("alert").last().innerText()).toBe("Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.");
  await page.context().setOffline(false);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await page.waitForURL(`${site.appUrl}/app/login`);
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
