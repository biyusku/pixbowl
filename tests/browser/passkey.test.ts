import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { ClaudeLikeProvider } from "../claude-client.ts";
import { CLAUDE_CLIENT, CLAUDE_CODE_CLIENT } from "../helpers.ts";

const SETUP_TOKEN = randomBytes(32).toString("hex");
const secret = randomBytes(32).toString("base64");
const dataDir = mkdtempSync(join(tmpdir(), "beslenme-"));
let appUrl: string;
let server: ChildProcess | undefined;
let browser: Browser;
let page: Page;
const pageErrors: string[] = [];

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((resolve) => probe.once("listening", resolve));
  const address = probe.address();
  probe.close();
  return typeof address === "object" && address ? address.port : 0;
}

async function startServer(env: Record<string, string>) {
  const child = spawn("node", ["dist/server/main.js"], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      APP_URL: appUrl,
      PORT: new URL(appUrl).port,
      DATABASE_PATH: join(dataDir, "app.db"),
      BETTER_AUTH_SECRET: secret,
      ...env,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`Sunucu açılmadı, çıkış kodu ${code}`)));
    child.stdout.on("data", (chunk: Buffer) => chunk.includes('"event":"start"') && resolve());
  });
  server = child;
}

async function stopServer() {
  if (!server) return undefined;
  const exited = new Promise((resolve) => server?.once("exit", resolve));
  server.kill("SIGTERM");
  return exited;
}

const heading = (name: string) => page.getByRole("heading", { name }).waitFor();
const click = (name: string) => page.getByRole("button", { name }).click();

/** E2E_SHOTS tanımlıysa sayfanın görüntüsünü oraya yazar. */
async function shot(name: string) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true });
}

beforeAll(async () => {
  appUrl = `http://localhost:${await freePort()}`;
  await startServer({ SETUP_TOKEN });
  browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? "chrome" });
  page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) pageErrors.push(message.text());
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
});

afterAll(async () => {
  await browser?.close();
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
});

test("yanlış kurulum anahtarı reddedilir, doğrusuyla passkey kaydolur", async () => {
  await page.goto(`${appUrl}/kurulum`);
  await heading("Passkey ekle");
  await shot("kurulum");
  await page.getByLabel("Kurulum anahtarı").fill("yanlis-anahtar");
  await click("Passkey oluştur");
  await page.getByText("Kurulum anahtarı kabul edilmedi.").waitFor();

  await page.getByLabel("Kurulum anahtarı").fill(SETUP_TOKEN);
  await click("Passkey oluştur");
  await heading("Oturumun açık");
  await shot("ana-sayfa");
});

test("sunucu SETUP_TOKEN olmadan yeniden başlayınca kayıt kapanır, passkey çalışmaya devam eder", async () => {
  await click("Çıkış yap");
  await heading("Giriş yap");
  expect(await stopServer()).toBe(0);
  await startServer({});

  await page.goto(`${appUrl}/kurulum`);
  await heading("Kurulum kapalı");
  await page.goto(`${appUrl}/giris`);
  await shot("giris");
  await click("Passkey ile giriş yap");
  await heading("Oturumun açık");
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
  expect(pageErrors).toEqual([]);
});
