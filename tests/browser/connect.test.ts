import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openPool } from "../../src/server/db/client.ts";
import { type Asker, catchReturns, CHATGPT, connectInTab } from "./assistants.ts";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// AI asistanını bağla (docs/parca-5c.md ve 6e): sayfa bağlantıyı kendiliğinden görür, Hesap onu gösterir ve keser.

let site: Site;
let page: Page;
let appUrl: string;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const button = (name: string) => page.getByRole("button", { name, exact: true });
const section = () => page.getByRole("region", { name: "AI asistanı bağlantısı" });
const ASKED = "GET /api/connections";

const connect = (options?: { asker?: Asker; allowed?: () => Promise<void> }) => connectInTab(page, appUrl, options);
const choice = (name: string) => page.getByRole("radio", { name, exact: true });
const steps = () => page.getByRole("list");

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await catchReturns(page);
  await site.start();
});
afterAll(() => site?.close());

test("bağlı değilken Hesap bağlama sayfasını açar; adres kopyalanır, Claude yeni sekmede açılır", async () => {
  await page.goto(`${appUrl}/app/account`);
  await section().getByRole("link", { name: "AI asistanını bağla" }).click();
  await heading("AI asistanını bağla");
  expect(new URL(page.url()).pathname).toBe("/app/connect");
  expect(await page.getByRole("navigation").count()).toBe(0);
  expect(await decorations(page)).toEqual([]);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: appUrl });
  await button("Kopyala").click();
  await page.getByRole("status").getByText("Kopyalandı.").waitFor();
  expect(await page.evaluate("navigator.clipboard.readText()")).toBe(`${appUrl}/mcp`);
  // Pano kapalıysa ne yapılacağı söylenir.
  await page.evaluate("navigator.clipboard.writeText = () => Promise.reject(new Error('kapalı'))");
  await button("Kopyala").click();
  await page.getByText("Kopyalanamadı; adresi seçip kopyala.").waitFor();

  const open = page.getByRole("link", { name: /^Claude’u aç/ });
  expect(await open.getAttribute("href")).toBe("https://claude.ai/customize/connectors");
  expect(await open.getAttribute("target")).toBe("_blank");
  await page.reload();
  await heading("AI asistanını bağla");
  // İlk durak asistan seçimidir, küme tek duraktır.
  await page.keyboard.press("Tab");
  expect(await page.evaluate("document.activeElement.type")).toBe("radio");
  expect((await tabStops(page, 3)).map((stop) => stop.replace("\n", " "))).toEqual(["Kopyala", "Claude’u aç (yeni sekmede)", "Sonra bağlarım"]);

  await button("Sonra bağlarım").click();
  await heading("Hesap");
});

test("asistan seçilir: adres ve izin adımı durur, ekleme adımı seçilene göre değişir", async () => {
  await page.goto(`${appUrl}/app/connect`);
  await heading("AI asistanını bağla");
  expect([await choice("Claude").isChecked(), await choice("ChatGPT").isChecked()]).toEqual([true, false]);
  const claude = await steps().innerText();
  expect(claude).toContain("“+ Add”, sonra “Add custom connector” seç");
  expect(claude).toContain("Ücretsiz hesap da olur. Sonra telefonundaki Claude’da da çalışır.");
  expect(claude).toContain("Claude seni buraya getirir.");
  expect(claude).not.toContain("ChatGPT");

  // Klavyeyle: seçime gelinir, okla değişir, odak seçimde kalır.
  await choice("Claude").focus();
  await page.keyboard.press("ArrowRight");
  expect(await choice("ChatGPT").isChecked()).toBe(true);
  expect(await page.evaluate("document.activeElement.type")).toBe("radio");
  const chatgpt = await steps().innerText();
  expect(chatgpt).toContain("Artı düğmesine bas, “Add custom MCP server” seç, adresi yapıştır, “Create as a plugin”e bas.");
  expect(chatgpt).toContain("Bu seçenek her ChatGPT hesabında yok. Göremiyorsan Claude’un ücretsiz hesabıyla bağlayabilirsin.");
  expect(chatgpt).toContain("ChatGPT seni buraya getirir.");
  // Telefonda çalıştığı ve ücretsiz hesabının yettiği ChatGPT için söylenmez.
  expect(await page.locator("main").innerText()).not.toMatch(/telefon|Ücretsiz hesap/);
  const open = page.getByRole("link", { name: "ChatGPT’yi aç (yeni sekmede)" });
  expect([await open.getAttribute("href"), await open.getAttribute("target")]).toEqual(["https://chatgpt.com/plugins", "_blank"]);
  expect((await tabStops(page, 3)).map((stop) => stop.replace("\n", " "))).toEqual(["Kopyala", "ChatGPT’yi aç (yeni sekmede)", "Sonra bağlarım"]);
  expect(await decorations(page)).toEqual([]);

  // Ekran okuyucu kümenin adını, seçeneğin adını ve kaçıncı olduğunu bilir.
  expect(await page.getByRole("group", { name: "Asistan" }).getByRole("radio").count()).toBe(2);
});

test.each([[360, "light"], [360, "dark"], [390, "light"], [390, "dark"]] as const)("%s px, %s: iki seçim de sığar, 200%% yazıda da kaymaz", async (width, colorScheme) => {
  await page.emulateMedia({ colorScheme });
  await page.setViewportSize({ width, height: 780 });
  await page.goto(`${appUrl}/app/connect`);
  for (const name of ["ChatGPT", "Claude"]) {
    for (const size of ["", "200%"]) {
      await page.evaluate(`document.documentElement.style.fontSize = "${size}"`);
      await page.locator("label", { hasText: name }).click();
      expect(await choice(name).isChecked()).toBe(true);
      expect(await slidesSideways(page), `${name} ${size}`).toBe(false);
    }
    await page.evaluate("document.documentElement.style.fontSize = ''");
    // Seçim değişince seçimin kendisi yerinden oynamaz: parmağın altındaki düğme kaçmaz.
    const top = async () => (await page.getByRole("group", { name: "Asistan" }).boundingBox())?.y;
    const before = await top();
    await page.locator("label", { hasText: name === "Claude" ? "ChatGPT" : "Claude" }).click();
    expect(await top()).toBe(before);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "light" });
});

test("sayfa arada bir sorar, sekme arkadayken hiç sormaz, öne gelince hemen sorar", async () => {
  await page.clock.install();
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("Bağlantı bekleniyor").waitFor();
  const asked = async (act: () => Promise<unknown>) => (await requestsDuring(page, act)).filter((request) => request === ASKED).length;
  const wait = async (seconds: number) => {
    for (let second = 0; second < seconds; second += 5) {
      await page.clock.runFor(5000);
      await page.waitForLoadState("networkidle");
    }
  };
  const show = (state: "visible" | "hidden") =>
    page.evaluate(`Object.defineProperty(document, "visibilityState", { value: "${state}", configurable: true }); document.dispatchEvent(new Event("visibilitychange"))`);

  const inFront = await asked(() => wait(60));
  expect(inFront).toBeGreaterThanOrEqual(5);
  expect(inFront).toBeLessThanOrEqual(6);
  await show("hidden");
  expect(await asked(() => wait(120))).toBe(0);
  expect(
    await asked(async () => {
      const answered = page.waitForResponse((response) => response.url().endsWith("/api/connections"));
      await show("visible");
      await answered;
    }),
  ).toBe(1);
  await page.clock.resume();
});

test("Claude bağlanınca sayfa kendiliğinden döner; Hesap son kullanımı gösterir ve bağlantıyı keser", async () => {
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("Bağlantı bekleniyor").waitFor();
  const claude = await connect({
    allowed: async () => {
      // İzin vermek yetmez: Claude henüz bağlanmadı.
      await page.reload();
      await page.getByText("Bağlantı bekleniyor").waitFor();
      expect(await page.getByText("Claude bağlandı").count()).toBe(0);
    },
  });
  // Kişi hiçbir şeye dokunmaz: adımların yerine yeni ekran gelir, odak başlığına geçer ve kaybolmaz.
  await heading("Claude bağlandı");
  await page.getByText("Kahvaltıda iki yumurta ve bir dilim ekmek yedim").waitFor();
  expect(await page.evaluate("document.activeElement.innerText")).toBe("Claude bağlandı");
  expect(await page.getByRole("heading").allInnerTexts()).toEqual(["Claude bağlandı"]);
  expect(await page.getByRole("listitem").count()).toBe(0);
  expect(await decorations(page)).toEqual([]);
  expect(await tabStops(page, 1)).toEqual(["Bugüne geç"]);
  await button("Bugüne geç").click();
  await heading("Bugün");

  await page.goto(`${appUrl}/app/account`);
  await section().getByText("Claude bağlı").waitFor();
  expect(await section().innerText()).toMatch(/Son kullanım bugün \d\d:\d\d/);
  // Adres ve adımlar bağlıyken de bulunur (test sırada).
  expect(await section().getByRole("link").allInnerTexts()).toEqual(["Bağlama adımları"]);
  expect(await decorations(page)).toEqual([]);

  // Vazgeçen kişinin bağlantısı durur, odak açan düğmeye döner.
  const cut = section().getByRole("button", { name: "Bağlantıyı kes" });
  const dialog = page.getByRole("dialog", { name: "Bağlantıyı kes" });
  await cut.click();
  await dialog.getByRole("button", { name: "Vazgeç" }).click();
  await dialog.waitFor({ state: "detached" });
  expect(await page.evaluate("document.activeElement.innerText")).toBe("Bağlantıyı kes");
  expect((await claude.callTool({ name: "get_meta", arguments: {} })).isError).toBeFalsy();

  // Yanıt gelmezse pencere açık kalır ve söyler.
  await cut.click();
  await page.context().setOffline(true);
  await dialog.getByRole("button", { name: "Bağlantıyı kes" }).click();
  expect(await dialog.getByRole("alert").innerText()).toContain("Sunucuya ulaşılamadı");
  await page.context().setOffline(false);
  await dialog.getByRole("button", { name: "Bağlantıyı kes" }).click();
  await section().getByRole("link", { name: "AI asistanını bağla" }).waitFor();
  await dialog.waitFor({ state: "detached" });
  await expect(claude.callTool({ name: "get_meta", arguments: {} })).rejects.toThrow();
});

test("kesilen bağlantı yeniden kurulurken izin baştan sorulur", async () => {
  const claude = await connect();
  expect((await claude.callTool({ name: "get_meta", arguments: {} })).isError).toBeFalsy();
  await claude.close();
  await page.goto(`${appUrl}/app/account`);
  await section().getByText("Claude bağlı").waitFor();
});

test("bağlı kişi adımları Hesap'tan açar; yalnızca sayfa açıkken kurulan bağlantı 'bağlandı' ekranını getirir", async () => {
  await page.goto(`${appUrl}/app/account`);
  await section().getByRole("link", { name: "Bağlama adımları" }).click();
  await heading("AI asistanını bağla");
  await page.getByText("Claude zaten bağlı, yeni bağlantı bekleniyor").waitFor();
  expect(await page.getByRole("listitem").count()).toBe(3);
  expect(await page.locator("code").innerText()).toBe(`${appUrl}/mcp`);
  await button("Hesaba dön").click();
  await heading("Hesap");

  // Kopan kişi yeniden izin verir. Eski kullanımı yeni bağlantı sayılmaz, izin vermesi de yetmez.
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("yeni bağlantı bekleniyor").waitFor();
  // İznin anı saniyeye yuvarlı saklanır; önceki test az önce izin verdi.
  await page.waitForTimeout(1000);
  const claude = await connect({
    allowed: async () => {
      const answered = page.waitForResponse((response) => response.url().endsWith("/api/connections"));
      await page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
      await answered;
      expect(await page.getByText("Claude bağlandı").count()).toBe(0);
      await page.getByText("bağlantı bekleniyor").waitFor();
    },
  });
  await heading("Claude bağlandı");
  await claude.close();
});

test("ilk açılışta Claude'u bağlayıp sayfadan çıkmış kişi dönünce adımları değil 'bağlandı' ekranını görür", async () => {
  const db = openPool(site.databaseUrl, { max: 1 });
  await db.$client.query("update profile set first_run_step = 'connect'");
  await db.$client.end();
  await page.goto(`${appUrl}/app/start`);
  await heading("Claude bağlandı");
  await button("Bugüne geç").click();
  await heading("Bugün");
});

test("Claude seçiliyken ChatGPT bağlanırsa da ekran geçer ve onun adını yazar; ikisi Hesap'ta birlikte durur", async () => {
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("Claude zaten bağlı, yeni bağlantı bekleniyor").waitFor();
  // Seçim değişince bekleme baştan başlamaz: eski bağlantı yeni sayılmaz.
  await page.locator("label", { hasText: "ChatGPT" }).click();
  await page.locator("label", { hasText: "Claude" }).click();
  await page.getByText("Claude zaten bağlı, yeni bağlantı bekleniyor").waitFor();
  const chatgpt = await connect({ asker: CHATGPT });
  await heading("ChatGPT bağlandı");
  expect(await page.evaluate("document.activeElement.innerText")).toBe("ChatGPT bağlandı");
  await button("Bugüne geç").click();
  await page.goto(`${appUrl}/app/account`);
  await section().getByText("ChatGPT bağlı").waitFor();
  await section().getByText("Claude bağlı").waitFor();
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("Claude ve ChatGPT zaten bağlı, yeni bağlantı bekleniyor").waitFor();
  await chatgpt.close();
});

test("bağlantı durumu okunamazsa sayfa söyler, adımlar durur", async () => {
  await page.route("**/api/connections", (route) => route.abort());
  await page.goto(`${appUrl}/app/connect`);
  await page.getByText("Bağlantının durumu şu an okunamıyor.").waitFor();
  await button("Kopyala").waitFor();
  await page.goto(`${appUrl}/app/account`);
  await section().getByText(/Sunucuya ulaşılamadı/).waitFor();
  await page.unroute("**/api/connections");
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
