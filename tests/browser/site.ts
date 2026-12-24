import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";
import { CONTROLLER } from "../controller.ts";
import { backFrom, chooseAccount, GOOGLE_CLIENT, type Person } from "../google.ts";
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

/** Sitenin tarayıcı testlerindeki kullanıcısı. */
export const DENIZ: Person = { sub: "1001", email: "deniz@example.com", name: "Deniz Yılmaz" };

/**
 * Derlenmiş sunucu, kendi veritabanı ve gerçek bir tarayıcı. Google'ın yerine `google.ts` geçer: sunucunun isteklerini
 * süreçten önce yüklenen `google-server.ts`, tarayıcının açtığı hesap seçme sayfasını buradaki yönlendirme karşılar.
 * `port` verilmezse boş olan bulunur.
 */
export async function openSite(options: BrowserContextOptions = {}, port?: number) {
  const database = `follow_test_site_${randomBytes(6).toString("hex")}`;
  await createDatabase(database);
  const appUrl = `http://localhost:${port ?? (await freePort())}`;
  /** Google dışındaki ortam değişkenleri. */
  const environment = { APP_URL: appUrl, DATABASE_URL: databaseUrl(database), BETTER_AUTH_SECRET: randomBytes(32).toString("base64"), ...CONTROLLER };
  const pageErrors: string[] = [];
  let server: ChildProcess | undefined;

  /** `clock` verilirse sunucunun saati o andan başlar. */
  async function startServer({ clock }: { clock?: string } = {}) {
    const files = [...(clock ? ["clock.mjs"] : []), "google-server.ts"].map((file) => new URL(file, import.meta.url).href);
    const preload = ["tsx", ...files].flatMap((file) => ["--import", file]);
    const child = spawn("node", [...preload, "dist/server/main.js"], {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        ...environment,
        PORT: new URL(appUrl).port,
        ...GOOGLE_CLIENT,
        ...(clock && { CLOCK_START: clock }),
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
  /** Google'ın sayfasında kim seçilir; null ise kişi vazgeçer. */
  let chosen: Person | null = DENIZ;
  await context.route("https://accounts.google.com/**", (route) => {
    const asked = route.request().url();
    const location = chosen ? chooseAccount(asked, chosen) : backFrom(asked, { error: "access_denied" });
    return route.fulfill({ status: 302, headers: { location } });
  });

  let userId: string | undefined;

  /** Sunucuyu başlatır, DENIZ giriş yapar; Bugün sayfası oturumla açılır. */
  async function start(server: { clock?: string } = {}) {
    await startServer(server);
    await page.goto(`${appUrl}/giris`);
    await page.getByRole("button", { name: "Google ile devam et" }).click();
    await page.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
    userId = await page.evaluate<string>("fetch('/api/auth/get-session').then((response) => response.json()).then(({ user }) => user.id)");
  }

  return {
    start,
    appUrl,
    databaseUrl: environment.DATABASE_URL,
    environment,
    /** `start` ile giren kişinin kimliği. */
    get userId() {
      if (!userId) throw new Error("Önce start çağrılmalı");
      return userId;
    },
    chooseInGoogle: (person: Person | null) => void (chosen = person),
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
