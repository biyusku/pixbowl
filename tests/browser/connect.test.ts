import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { askAsClaude, CLAUDE_RETURN } from "./claude.ts";
import { decorations, tabStops } from "./plain.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// Claude'unu bağla (docs/parca-5c.md): sayfa bağlantıyı kendiliğinden görür, Hesap onu gösterir ve keser.

let site: Site;
let page: Page;
let appUrl: string;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const button = (name: string) => page.getByRole("button", { name, exact: true });
const section = () => page.getByRole("region", { name: "Claude bağlantısı" });
const ASKED = "GET /api/connections";

/** Kişi Claude'da adresi ekler ve başka bir sekmede izin verir; Claude bağlanıp kullanmaya başlar. */
async function connectClaude() {
  const tab = await page.context().newPage();
  const claude = await askAsClaude(tab, appUrl);
  await tab.goto(claude.address);
  await tab.getByRole("button", { name: "İzin ver" }).click();
  await claude.returned();
  const client = await claude.connect();
  await tab.close();
  return client;
}

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  // Yetki kodu gerçek claude.ai'ye gitmesin; dönüş adresi tarayıcıda yakalanır.
  await page.context().route(`${CLAUDE_RETURN}**`, (route) => route.fulfill({ body: "geri döndü" }));
  await site.start();
});
afterAll(() => site?.close());

test("bağlı değilken Hesap bağlama sayfasını açar; adres kopyalanır, Claude yeni sekmede açılır", async () => {
  await page.goto(`${appUrl}/hesap`);
  await section().getByRole("link", { name: "Claude’unu bağla" }).click();
  await heading("Claude’unu bağla");
  expect(new URL(page.url()).pathname).toBe("/bagla");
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
  await heading("Claude’unu bağla");
  expect((await tabStops(page, 3)).map((stop) => stop.replace("\n", " "))).toEqual(["Kopyala", "Claude’u aç (yeni sekmede)", "Sonra bağlarım"]);

  await button("Sonra bağlarım").click();
  await heading("Hesap");
});

test("sayfa arada bir sorar, sekme arkadayken hiç sormaz, öne gelince hemen sorar", async () => {
  await page.clock.install();
  await page.goto(`${appUrl}/bagla`);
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
  await page.goto(`${appUrl}/bagla`);
  await page.getByText("Bağlantı bekleniyor").waitFor();
  const claude = await connectClaude();
  // Kişi hiçbir şeye dokunmaz.
  await page.getByText("Claude bağlandı").waitFor();
  await page.getByText("Kahvaltıda iki yumurta ve bir dilim ekmek yedim").waitFor();
  expect(await button("Sonra bağlarım").count()).toBe(0);
  await button("Bugüne geç").click();
  await heading("Bugün");

  await page.goto(`${appUrl}/hesap`);
  await section().getByText("Claude bağlı").waitFor();
  expect(await section().innerText()).toMatch(/Son kullanım bugün \d\d:\d\d/);
  expect(await section().getByRole("link").count()).toBe(0);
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
  await section().getByRole("link", { name: "Claude’unu bağla" }).waitFor();
  await dialog.waitFor({ state: "detached" });
  await expect(claude.callTool({ name: "get_meta", arguments: {} })).rejects.toThrow();
});

test("kesilen bağlantı yeniden kurulurken izin baştan sorulur", async () => {
  const claude = await connectClaude();
  expect((await claude.callTool({ name: "get_meta", arguments: {} })).isError).toBeFalsy();
  await claude.close();
  await page.goto(`${appUrl}/hesap`);
  await section().getByText("Claude bağlı").waitFor();
});

test("bağlantı durumu okunamazsa sayfa söyler, adımlar durur", async () => {
  await page.route("**/api/connections", (route) => route.abort());
  await page.goto(`${appUrl}/bagla`);
  await page.getByText("Bağlantının durumu şu an okunamıyor.").waitFor();
  await button("Kopyala").waitFor();
  await page.goto(`${appUrl}/hesap`);
  await section().getByText(/Sunucuya ulaşılamadı/).waitFor();
  await page.unroute("**/api/connections");
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
