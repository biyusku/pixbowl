import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";
import { GOOGLE_CLIENT } from "../google.ts";
import { createDatabase, databaseUrl, dropDatabase } from "../postgres.ts";

async function freePort(): Promise<number> {
  const probe = createServer().listen(0);
  await new Promise((resolve) => probe.once("listening", resolve));
  const address = probe.address();
  probe.close();
  return typeof address === "object" && address ? address.port : 0;
}

/** Türkçe telefon: tarih ve saat kutuları kullanıcının göreceği biçimde çıksın. */
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "tr-TR" } satisfies BrowserContextOptions;

/** Derlenmiş sunucu, kendi veritabanı ve sanal passkey'i olan gerçek bir tarayıcı. `port` verilmezse boş olan bulunur. */
export async function openSite(options: BrowserContextOptions = {}, port?: number) {
  const setupToken = randomBytes(32).toString("hex");
  const secret = randomBytes(32).toString("base64");
  const database = `follow_test_site_${randomBytes(6).toString("hex")}`;
  await createDatabase(database);
  const appUrl = `http://localhost:${port ?? (await freePort())}`;
  const pageErrors: string[] = [];
  let server: ChildProcess | undefined;

  /** `clock` verilirse sunucunun saati o andan başlar. */
  async function startServer({ clock, ...env }: { clock?: string; SETUP_TOKEN?: string } = {}) {
    const preload = clock ? ["--import", new URL("./clock.mjs", import.meta.url).href] : [];
    const child = spawn("node", [...preload, "dist/server/main.js"], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        APP_URL: appUrl,
        PORT: new URL(appUrl).port,
        DATABASE_URL: databaseUrl(database),
        BETTER_AUTH_SECRET: secret,
        ...GOOGLE_CLIENT,
        ...(clock && { CLOCK_START: clock }),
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
    const stopped = server;
    if (!stopped) return undefined;
    server = undefined;
    const exited = new Promise((resolve) => stopped.once("exit", resolve));
    stopped.kill("SIGTERM");
    return exited;
  }

  const browser: Browser = await chromium.launch({
    channel: process.env.E2E_CHANNEL ?? "chrome",
    // Tarih ve saat kutularının biçimi sayfanın değil tarayıcının dilinden gelir; Linux'ta ortam değişkeninden okunur.
    env: { ...process.env, LANGUAGE: "tr" },
  });
  const context = await browser.newContext({ ...PHONE, ...options });
  const page: Page = await context.newPage();
  // Beklenen her şey bir iki saniyede olur; bozuk bir testin yarım dakika beklemesinin yararı yok.
  page.setDefaultTimeout(15_000);
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) pageErrors.push(message.text());
  });
  const cdp = await context.newCDPSession(page);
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

  /** Sunucuyu kurulum açıkken başlatıp passkey kaydeder; Bugün sayfası oturumla açılır. */
  async function start(server: { clock?: string } = {}) {
    await startServer({ ...server, SETUP_TOKEN: setupToken });
    await page.goto(`${appUrl}/kurulum`);
    await page.getByLabel("Kurulum anahtarı").fill(setupToken);
    await page.getByRole("button", { name: "Passkey oluştur" }).click();
    await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
  }

  return {
    start,
    appUrl,
    databaseUrl: databaseUrl(database),
    setupToken,
    page,
    pageErrors,
    startServer,
    stopServer,
    async close() {
      await browser.close();
      await stopServer();
      await dropDatabase(database);
    },
  };
}

export type Site = Awaited<ReturnType<typeof openSite>>;

/** `act` sürerken sayfanın attığı istekler: yöntemi ve yolu. */
export async function requestsDuring(page: Page, act: () => Promise<unknown>) {
  const requests: string[] = [];
  const listen = (request: { method: () => string; url: () => string }) => requests.push(`${request.method()} ${new URL(request.url()).pathname}`);
  page.on("request", listen);
  await act();
  page.off("request", listen);
  return requests;
}
