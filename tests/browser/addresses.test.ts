import { connect } from "node:net";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createPasswordCode } from "../../src/server/auth/new-password.ts";
import { openPool } from "../../src/server/db/client.ts";
import { askToConnect, CHATGPT, CLAUDE, catchReturns } from "./assistants.ts";
import { DENIZ, enter, openSite, type Site } from "./site.ts";

// Eski adresler gerçek tarayıcıda ve derlenmiş sunucuda (docs/parca-6e.md, "Ek"). Tablonun tamamı tests/http/addresses.test.ts'te.

let site: Site;
let page: Page;
beforeAll(async () => {
  site = await openSite({ landing: true });
  page = site.page;
  await site.startServer();
  await site.addAccount(DENIZ);
  await catchReturns(page);
});
afterAll(() => site?.close());

const heading = (name: string) => page.getByRole("heading", { level: 1, name, exact: true }).waitFor();

test("dönen sayfalarda ve onların bütün dosyalarında eski adres kalmamıştır", async () => {
  const OLD = /["'`(=]\/(hafta|hedefler|hesap|gecmis|giris|kayit|parola|basla|hesapla|bagla|onay|gizlilik|hata|simge|paylasim)(?![\p{L}\d-])|[?&](gun|sekme|silindi|profil)(?![\p{L}\d])|["'`](gun|sekme|silindi|profil)["'`]/gu;
  const seen = new Map<string, string>();
  async function read(path: string) {
    if (seen.has(path)) return;
    const response = await fetch(new URL(path, site.appUrl));
    expect(response.status, path).toBe(200);
    const text = await response.text();
    seen.set(path, text);
    for (const [, file] of text.matchAll(/["'`(](?:\/|\.\/|\.\.\/)?((?:assets\/)?[\w.-]+-[\w-]{8}\.(?:js|css))["'`)]/g)) await read(`/assets/${file!.replace("assets/", "")}`);
  }
  for (const path of ["/app", "/tr", "/privacy", "/manifest.webmanifest"]) await read(path);
  expect([...seen.keys()].filter((path) => path.endsWith(".js")).length).toBeGreaterThanOrEqual(2);
  expect([...seen.keys()].some((path) => path.endsWith(".css"))).toBe(true);
  for (const [path, text] of seen) expect([path, text.match(OLD)]).toEqual([path, null]);
  // Aramanın kendisi çalışıyor.
  expect(`href:"/giris" x("/simge/a.png") \`/?gun=\${a}\` get("gun")`.match(OLD)).toHaveLength(4);
});

// Tek ayrım kesme imidir: tarayıcı da sunucunun adres okuyucusu da onu sorguda %27 yazar.
test("sorgu, sunucuya geldiği baytlarla geri yazılır", async () => {
  const query = "client_id=https%3a%2F%2Fclaude.ai%2fx&scope=a+b%20c&state=%7E~*()!&z=&z&a=2&a=1&sig=A%2Bb/c==";
  const answer = await new Promise<string>((resolve, reject) => {
    let text = "";
    const socket = connect(Number(new URL(site.appUrl).port), "localhost", () => socket.write(`GET /giris?silindi&${query} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
    socket.on("data", (chunk) => (text += chunk)).on("end", () => resolve(text)).on("error", reject);
  });
  expect(answer).toContain("HTTP/1.1 301 ");
  expect(/^location: (.*)\r$/im.exec(answer)?.[1]).toBe(`/app/login?deleted&${query}`);
});

test("eski yer imleri aynı haftayı ve günü açar; silinen hesabın bildirimi görünür", async () => {
  await page.goto(`${site.appUrl}/giris?silindi`);
  await page.getByText("Hesabın silindi.").waitFor();
  expect(page.url()).toBe(`${site.appUrl}/app/login`);
  await enter(page, DENIZ.email);
  await heading("Bugün");

  await page.goto(`${site.appUrl}/hafta?gun=2026-12-28`);
  await heading("Hafta");
  expect(page.url()).toBe(`${site.appUrl}/app/week?day=2026-12-28`);
  expect(await page.locator("header p").first().innerText()).toMatch(/^28 Ara.* 3 Oca/);

  await page.goto(`${site.appUrl}/?gun=2026-12-28`);
  await heading("Pazartesi");
  expect(page.url()).toBe(`${site.appUrl}/app?day=2026-12-28`);
});

test("yolda olan parola bağlantısı kodunu korur, parola değişir", async () => {
  const pool = openPool(site.databaseUrl, { max: 1 });
  const code = await createPasswordCode(pool, DENIZ.email);
  await pool.$client.end();
  await page.context().clearCookies();
  await page.goto(`${site.appUrl}/parola#${code}`);
  await page.getByText(DENIZ.email).waitFor();
  expect(page.url()).toBe(`${site.appUrl}/app/reset-password#${code}`);
  await page.getByLabel("Yeni parola", { exact: true }).fill("yepyeni bir parola");
  await page.keyboard.press("Enter");
  await heading("Bugün");
  await page.context().clearCookies();
  await page.goto(`${site.appUrl}/giris`);
  await enter(page, DENIZ.email, { password: "yepyeni bir parola" });
  await heading("Bugün");
  expect(page.url()).toBe(`${site.appUrl}/app`);
});

test.each([
  ["Claude", CLAUDE],
  ["ChatGPT", CHATGPT],
])("%s: istek eski giriş ve eski izin adresinden sürer, bağlantı kurulur", async (_, asker) => {
  await page.context().clearCookies();
  const assistant = await askToConnect(page, site.appUrl, asker);
  await page.goto(assistant.address);
  await heading("Giriş yap");
  await page.goto(`${site.appUrl}/giris${new URL(page.url()).search}`);
  await heading("Giriş yap");
  expect(new URL(page.url()).pathname).toBe("/app/login");
  await enter(page, DENIZ.email, { password: "yepyeni bir parola" });
  await heading("Erişim izni isteniyor");
  const { search } = new URL(page.url());
  await page.goto(`${site.appUrl}/onay${search}`);
  await heading("Erişim izni isteniyor");
  expect(page.url()).toBe(`${site.appUrl}/app/consent${search}`);
  await page.getByRole("button", { name: "İzin ver" }).click();
  await assistant.returned();
  const client = await assistant.connect();
  expect((await client.callTool({ name: "get_meta", arguments: {} })).structuredContent).toMatchObject({ time_zone: "Europe/Istanbul" });
  await client.close();
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
