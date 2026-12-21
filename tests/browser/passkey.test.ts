import { join } from "node:path";
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ClaudeLikeProvider } from "../claude-client.ts";
import { CLAUDE_CLIENT, CLAUDE_CODE_CLIENT } from "../helpers.ts";
import { decorations } from "./plain.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let appUrl: string;

const heading = (name: string) => page.getByRole("heading", { name }).waitFor();
const click = (name: string) => page.getByRole("button", { name }).click();

/** E2E_SHOTS tanımlıysa sayfanın görüntüsünü oraya yazar. */
async function shot(name: string) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true });
}

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await site.startServer({ SETUP_TOKEN: site.setupToken });
});

afterAll(() => site?.close());

test("yanlış kurulum anahtarı reddedilir, doğrusuyla passkey kaydolur", async () => {
  await page.goto(`${appUrl}/kurulum`);
  await heading("Passkey ekle");
  await shot("kurulum");
  // Boş anahtar sunucuya gitmeden sorulur.
  await click("Passkey oluştur");
  await page.getByText("Kurulum anahtarını yaz.").waitFor();
  await page.getByLabel("Kurulum anahtarı").fill("yanlis-anahtar");
  await click("Passkey oluştur");
  await page.getByText("Kurulum anahtarı kabul edilmedi.").waitFor();

  await page.getByLabel("Kurulum anahtarı").fill(site.setupToken);
  await click("Passkey oluştur");
  await heading("Bugün");
});

test("kabuk: sayfalar arasında gezilir, hesap sayfası bağlayıcı adresini gösterir", async () => {
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  expect(await tab("Bugün").getAttribute("aria-current")).toBe("page");
  await tab("Hesap").click();
  await heading("Hesap");
  expect(new URL(page.url()).pathname).toBe("/hesap");
  expect(await tab("Hesap").getAttribute("aria-current")).toBe("page");
  expect(await page.locator("main").innerText()).toContain(`${appUrl}/mcp`);
  await page.goBack();
  await heading("Bugün");
  await page.goto(`${appUrl}/hesap`);
  await heading("Hesap");
  await shot("hesap");

  // Adres tek dokunuşla panoya kopyalanır; olmazsa ne yapılacağı söylenir.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: appUrl });
  await click("Adresi kopyala");
  await page.getByRole("status").getByText("Kopyalandı.").waitFor();
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(`${appUrl}/mcp`);
});

test("sunucu SETUP_TOKEN olmadan yeniden başlayınca kayıt kapanır, passkey çalışmaya devam eder", async () => {
  await click("Çıkış yap");
  await heading("Giriş yap");
  for (const path of ["/", "/hesap"]) {
    await page.goto(`${appUrl}${path}`);
    await heading("Giriş yap");
    expect(new URL(page.url()).pathname).toBe("/giris");
  }
  expect(await site.stopServer()).toBe(0);
  await site.startServer();

  await page.goto(`${appUrl}/kurulum`);
  await heading("Kurulum kapalı");
  expect(await decorations(page)).toEqual([]);
  await page.goto(`${appUrl}/giris`);
  await shot("giris");
  await click("Passkey ile giriş yap");
  await heading("Bugün");
});

test.each([
  ["claude.ai", CLAUDE_CLIENT.client_id, "https://claude.ai/api/mcp/auth_callback", "claude.ai"],
  ["Claude Code", CLAUDE_CODE_CLIENT.client_id, "http://localhost:53817/callback", "localhost:53817"],
])("%s: giriş, onay ve get_meta", async (name, clientId, redirectUrl, redirectHost) => {
  await page.context().clearCookies();
  // Yetki kodu gerçek claude.ai'ye gitmesin; dönüş adresi tarayıcıda yakalanır.
  await page.route(`${redirectUrl}**`, (route) => route.fulfill({ body: "geri döndü" }));

  const mcpUrl = new URL(`${appUrl}/mcp`);
  const authProvider = new ClaudeLikeProvider(clientId, redirectUrl);
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider });
  await expect(new Client({ name, version: "1.0.0" }).connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);

  await page.goto(String(authProvider.authorizationUrl));
  await heading("Giriş yap");
  await click("Passkey ile giriş yap");
  await heading("Erişim izni isteniyor");
  const text = await page.locator("main").innerText();
  expect(await decorations(page)).toEqual([]);
  expect(text).toContain(redirectHost);
  expect(text).toContain("nutrition:read");
  expect(text).toContain("nutrition:write");
  expect(text.includes("Bağlantıyı az önce kendin başlatmadıysan reddet")).toBe(redirectHost !== "claude.ai");
  await shot(`onay-${redirectHost.replace(/\W/g, "-")}`);

  await click("İzin ver");
  await page.waitForURL((url) => url.href.startsWith(redirectUrl));
  await transport.finishAuth(new URL(page.url()).searchParams);

  const client = new Client({ name, version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider }));
  const { structuredContent } = await client.callTool({ name: "get_meta", arguments: {} });
  expect(structuredContent).toMatchObject({ time_zone: "Europe/Istanbul", day_start: "04:00" });
  await client.close();
});

test("reddedilince uygulamaya access_denied döner", async () => {
  const redirectUrl = "https://claude.ai/api/mcp/auth_callback";
  const authProvider = new ClaudeLikeProvider(CLAUDE_CLIENT.client_id, redirectUrl);
  const transport = new StreamableHTTPClientTransport(new URL(`${appUrl}/mcp`), { authProvider });
  await expect(new Client({ name: "ret", version: "1.0.0" }).connect(transport)).rejects.toThrow();
  await page.goto(String(authProvider.authorizationUrl));
  await heading("Erişim izni isteniyor");
  await click("Reddet");
  await page.waitForURL((url) => url.href.startsWith(redirectUrl));
  expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
