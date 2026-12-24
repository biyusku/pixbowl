import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { CONTROLLER } from "../controller.ts";
import type { Person } from "../google.ts";
import { CLAUDE_CLIENT, CLAUDE_CODE_CLIENT } from "../helpers.ts";
import { askAsClaude, catchClaudeReturn, CLAUDE_RETURN } from "./claude.ts";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import { DENIZ, openSite, requestsDuring, type Site } from "./site.ts";

/** Hesabı hazır olan ikinci kişi. */
const OTHER: Person = { sub: "3002", email: "baska@example.com", name: "Başka Kişi" };

let site: Site;
let page: Page;
let appUrl: string;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const click = (name: string) => page.getByRole("button", { name }).click();
const withGoogle = () => click("Google ile devam et");
const alertText = () => page.getByRole("alert").innerText();
/** Rıza sayfasındaki iki kutuyu işaretleyip ilerler. */
async function consent() {
  await heading("Başlamadan önce");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await click("Devam et");
}
/** Oturumu kapalı bir tarayıcı; Google'da verilen kişi seçilecek. */
async function arrive(person: Person | null, path = "/giris") {
  await page.context().clearCookies();
  site.chooseInGoogle(person);
  await page.goto(`${appUrl}${path}`);
  await heading("Beslenme Takibi");
}
const signedInEmail = () =>
  page.evaluate<string | undefined>("fetch('/api/auth/get-session').then((response) => response.json()).then((session) => session?.user.email)");

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await site.startServer();
  await site.addAccount(DENIZ);
  await site.addAccount(OTHER);
  await catchClaudeReturn(page);
  await page.route("http://localhost:53817/callback**", (route) => route.fulfill({ body: "geri döndü" }));
});
beforeEach(() => site.chooseInGoogle(DENIZ));

afterAll(() => site?.close());

test("Google ile girince Bugün açılır; oturumsuz her sayfa girişe gider", async () => {
  await arrive(DENIZ);
  await withGoogle();
  await heading("Bugün");
  expect(await signedInEmail()).toBe(DENIZ.email);

  await page.goto(`${appUrl}/hesap`);
  await click("Çıkış yap");
  await heading("Beslenme Takibi");
  for (const path of ["/hafta", "/hedefler", "/gecmis", "/basla", "/hesapla", "/bagla"]) {
    await page.goto(`${appUrl}${path}`);
    await heading("Beslenme Takibi");
    expect(new URL(page.url()).pathname, path).toBe("/giris");
    expect(await page.getByRole("heading").count(), path).toBe(1);
  }
});

describe("tanıtım", () => {
  const shown = ["Beslenme Takibi", "Yazman yeter", "Günün burada", "Verin senin"];

  test("oturumu olmayana ana adreste açılır, veri çekmez; Gizlilik'e gidip dönülür", async () => {
    await page.context().clearCookies();
    const requests = await requestsDuring(page, async () => {
      await page.goto(appUrl);
      await heading("Verin senin");
      await page.waitForLoadState("networkidle");
    });
    expect(requests.filter((request) => /\/api\/|\/mcp/.test(request))).toEqual([]);
    expect(await page.getByRole("heading").allInnerTexts()).toEqual(shown);
    expect(await decorations(page)).toEqual([]);
    expect(await page.getByRole("navigation").count()).toBe(0);
    // Gerçek kartın kendisi: ana sayı, hedef cümlesi ve makrolar.
    const day = (await page.getByRole("region", { name: "Örnek gün" }).innerText()).replace(/\s+/g, " ");
    expect(day).toContain("1.480 kcal 2.100 kcal hedefin %70’i");
    expect(day).toMatch(/Protein 97 g.*142 g.*Yağ 32 g eksik.*Lif 19 g/i);

    await page.getByRole("link", { name: "Gizlilik" }).click();
    await heading("Gizlilik");
    await click("Geri");
    await heading("Yazman yeter");
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("Google'da vazgeçen tanıtıma döner; alttaki düğme de girişi açar", async () => {
    await page.context().clearCookies();
    site.chooseInGoogle(null);
    await page.goto(appUrl);
    const buttons = page.getByRole("button", { name: "Google ile devam et" });
    await buttons.last().click();
    expect(await alertText()).toBe("Google’da vazgeçtin. Girmek için yeniden dene.");
    await heading("Verin senin");
    expect(page.url()).toBe(`${appUrl}/`);
    site.chooseInGoogle(DENIZ);
    await buttons.last().click();
    await heading("Bugün");
    await page.goto(appUrl);
    await heading("Bugün");
  });

  test("çerezi duran ama oturumu bitmiş kişi girişe gider", async () => {
    await arrive(DENIZ);
    await withGoogle();
    await heading("Bugün");
    const [cookie] = (await page.context().cookies()).filter(({ name }) => name.includes("session_token"));
    await page.context().clearCookies();
    await page.context().addCookies([{ ...cookie!, value: "gecersiz" }]);
    await page.goto(appUrl);
    await heading("Beslenme Takibi");
    expect(new URL(page.url()).pathname).toBe("/giris");
  });

  test.each([360, 390])("%s px'te ve iki kat yazıda yatay kaymaz; klavyeyle gezilir", async (width) => {
    await page.context().clearCookies();
    await page.setViewportSize({ width, height: 780 });
    await page.goto(appUrl);
    await heading("Beslenme Takibi");
    expect(await tabStops(page, 3)).toEqual(["Google ile devam et", "Gizlilik", "Google ile devam et"]);
    expect(await slidesSideways(page)).toBe(false);
    await page.evaluate("document.documentElement.style.fontSize = '200%'");
    expect(await slidesSideways(page)).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("başlık, açıklama ve paylaşım görseli yazılı; görsel açılır", async () => {
    await page.goto(appUrl);
    expect(await page.title()).toBe("Beslenme Takibi");
    const meta = (name: string) => page.locator(`meta[name="${name}"], meta[property="${name}"]`).getAttribute("content");
    expect(await meta("description")).toContain("Ne yediğini Claude’a yaz.");
    expect(await meta("og:image")).toBe(`${appUrl}/paylasim.png`);
    const image = await page.request.get(`${appUrl}/paylasim.png`);
    expect([image.status(), image.headers()["content-type"]]).toEqual([200, "image/png"]);
  });
});

test("aydınlatma metni oturumsuz açılır, işleyeni ve adresini söyler; geri düğmesi Claude'un isteğini kaybetmez", async () => {
  await arrive(DENIZ, "/giris?client_id=x&sig=imza");
  await page.getByRole("link", { name: "Gizlilik" }).click();
  await heading("Gizlilik");
  const text = await page.locator("main").innerText();
  expect(text).toContain(`Verinin sorumlusu ${CONTROLLER.CONTROLLER_NAME}.`);
  expect(await page.getByRole("link", { name: CONTROLLER.CONTACT_EMAIL }).first().getAttribute("href")).toBe(`mailto:${CONTROLLER.CONTACT_EMAIL}`);
  expect(text).not.toMatch(/[{}]/);
  expect(text).toMatch(/Bu metin \d+ \p{L}+ \d{4} tarihlidir/u);
  await click("Geri");
  await heading("Beslenme Takibi");
  expect(page.url()).toBe(`${appUrl}/giris?client_id=x&sig=imza`);

  // Adresi elle yazan kişinin döneceği sayfa yoktur, ana sayfaya gider.
  await page.goto(`${appUrl}/gizlilik`);
  await heading("Gizlilik");
  await click("Geri");
  await heading("Beslenme Takibi");
});

test("kabuk: sayfalar arasında gezilir, sunucu yeniden başlayınca oturum açık kalır", async () => {
  await arrive(DENIZ);
  await withGoogle();
  await heading("Bugün");
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  expect(await tab("Bugün").getAttribute("aria-current")).toBe("page");
  await tab("Hesap").click();
  await heading("Hesap");
  expect(new URL(page.url()).pathname).toBe("/hesap");
  expect(await tab("Hesap").getAttribute("aria-current")).toBe("page");
  await page.goBack();
  await heading("Bugün");
  await page.goto(`${appUrl}/hesap`);
  await heading("Hesap");

  // Oturum veritabanındadır; sunucu yeniden başlayınca da açık kalır.
  expect(await site.stopServer()).toBe(0);
  await site.startServer();
  await page.goto(appUrl);
  await heading("Bugün");
});

describe("girilemezse sayfa ne olduğunu ve ne yapılacağını söyler", () => {
  test("Google'da vazgeçen kişi yeniden deneyip girer; yenilenen sayfada eski hata durmaz", async () => {
    await arrive(null);
    await withGoogle();
    expect(await alertText()).toBe("Google’da vazgeçtin. Girmek için yeniden dene.");
    expect(await signedInEmail()).toBeUndefined();
    expect(page.url()).toBe(`${appUrl}/giris`);
    await page.reload();
    await heading("Beslenme Takibi");
    expect(await page.getByRole("alert").count()).toBe(0);

    await withGoogle();
    await page.getByRole("alert").waitFor();
    site.chooseInGoogle(DENIZ);
    await withGoogle();
    await heading("Bugün");
  });

  test("doğrulanmamış e-posta, başkasının e-postası ve tanınmayan istek", async () => {
    await arrive({ sub: "2001", email: "dogrulanmamis@example.com", email_verified: false });
    await withGoogle();
    expect(await alertText()).toContain("e-postası doğrulanmamış");
    site.chooseInGoogle({ sub: "2002", email: DENIZ.email });
    await withGoogle();
    await page.getByText("başka bir Google hesabıyla kayıtlı").waitFor();
    await page.goto(`${appUrl}/api/auth/callback/google?code=x&state=uydurma`);
    expect(await alertText()).toContain("Giriş isteğinin süresi dolmuş");
    await page.goto(`${appUrl}/giris?error=${encodeURIComponent("Şu adrese git: kötü.example")}`);
    expect(await alertText()).toBe("Giriş tamamlanamadı. Yeniden dene.");
    expect(await signedInEmail()).toBeUndefined();
  });

  test("sunucuya ulaşılamazsa düğme yeniden basılabilir kalır", async () => {
    await arrive(DENIZ);
    await page.context().setOffline(true);
    await withGoogle();
    expect(await alertText()).toBe("Sunucuya ulaşılamadı. Bağlantını denetleyip yeniden dene.");
    await page.context().setOffline(false);
    await withGoogle();
    await heading("Bugün");
  });

  test("Google'ın sayfasından geri dönülünce düğme yeniden basılabilir", async () => {
    await arrive(DENIZ);
    await page.context().route("https://accounts.google.com/**", (route) => route.fulfill({ status: 204 }), { times: 1 });
    await withGoogle();
    await page.locator("button:disabled").waitFor();
    // Tarayıcı sayfayı bıraktığı haliyle geri getirdiğinde yalnızca bu olay gelir; testteki Chrome o önbelleği kullanmaz.
    await page.evaluate("dispatchEvent(new Event('pageshow'))");
    await withGoogle();
    await heading("Bugün");
  });
});

const claudeAsks = (clientId?: string, redirectUrl?: string) => askAsClaude(page, appUrl, clientId, redirectUrl);

describe("Claude bağlanırken", () => {
  // Giriş sınırının sayacı sunucunun belleğindedir; yukarıdaki girişler buradakilerin hakkını yemesin.
  beforeAll(async () => {
    await site.stopServer();
    await site.startServer();
  });

  test.each([
    ["claude.ai, hesabı olmayan kişi", CLAUDE_CLIENT.client_id, CLAUDE_RETURN, "claude.ai", { sub: "3001", email: "yeni@example.com" }],
    ["Claude Code, hesabı olan kişi", CLAUDE_CODE_CLIENT.client_id, "http://localhost:53817/callback", "localhost:53817", DENIZ],
  ])("%s: giriş, aynı isteğin onayı ve get_meta", async (_, clientId, redirectUrl, redirectHost, person) => {
    await page.context().clearCookies();
    site.chooseInGoogle(person);
    const claude = await claudeAsks(clientId, redirectUrl);
    await page.goto(claude.address);
    await heading("Beslenme Takibi");
    expect(await page.locator("main").innerText()).toContain("Claude hesabına bağlanmak istiyor.");
    await withGoogle();
    // Yeni kişiye yalnızca rıza sorulur; Claude'un isteği kaybolmadan onaya geçilir.
    if (person !== DENIZ) await consent();
    await heading("Erişim izni isteniyor");
    const text = await page.locator("main").innerText();
    expect(await decorations(page)).toEqual([]);
    expect(text).toContain(person.email);
    // Erişim isteyenin kendisine gidiyorsa tek satır; başka yere gidiyorsa ikisi de ayrı ayrı yazar.
    const elsewhere = redirectHost !== "claude.ai";
    expect(text.split("\n").filter((line) => line === "claude.ai")).toHaveLength(1);
    expect(text.includes("İzin verirsen erişim şu adrese gönderilir")).toBe(elsewhere);
    expect(text.split("\n").includes(redirectHost)).toBe(true);
    expect(text.includes("Kendini “Claude Code” olarak tanıtıyor")).toBe(elsewhere);
    for (const line of ["Günlüğünü, hedeflerini ve beden bilgilerini okuma", "Bunlara ekleme yapma, değiştirme ve silme", "Sen siteyi açmasan da bağlı kalma"]) {
      expect(text.split("\n")).toContain(line);
    }
    // İkisinin kimliği de Claude'un alan adıyla kanıtlıdır.
    expect(text).toContain("Okudukları Claude’un şirketi Anthropic’e gider.");
    expect(text).not.toMatch(/nutrition|offline/);
    expect(text.includes("Bağlantıyı az önce kendin başlatmadıysan reddet")).toBe(elsewhere);

    await click("İzin ver");
    await claude.returned();
    const client = await claude.connect();
    const { structuredContent } = await client.callTool({ name: "get_meta", arguments: {} });
    expect(structuredContent).toMatchObject({ time_zone: "Europe/Istanbul", day_start: "04:00" });
    await client.close();
  });

  test("izin vermeden önce Gizlilik okunur; dönünce aynı istek durur ve izin verilir", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await withGoogle();
    await heading("Erişim izni isteniyor");
    const request = page.url();
    const opened = page.context().waitForEvent("page");
    await page.getByRole("link", { name: "Gizlilik (yeni sekmede)" }).click();
    const privacy = await opened;
    await privacy.getByRole("heading", { name: "Gizlilik", exact: true }).waitFor();
    // Bu sekmede geri dönülecek sayfa yoktur; düğme onu kapatır.
    const closed = privacy.waitForEvent("close");
    await privacy.getByRole("button", { name: "Geri" }).click();
    await closed;
    expect(page.url()).toBe(request);
    await click("İzin ver");
    await claude.returned();
    await (await claude.connect()).close();
  });

  test("Google'da vazgeçse de istek kaybolmaz: yeniden deneyince onaya gelir; reddedince Claude'a access_denied döner", async () => {
    await page.context().clearCookies();
    site.chooseInGoogle(null);
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await withGoogle();
    expect(await alertText()).toContain("Google’da vazgeçtin");
    expect(await page.locator("main").innerText()).toContain("Claude hesabına bağlanmak istiyor.");
    site.chooseInGoogle(DENIZ);
    await withGoogle();
    await heading("Erişim izni isteniyor");
    await click("Reddet");
    await claude.returned();
    expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
  });

  test("yalnızca klavyeyle, 360 px'te ve uzun e-postayla da girilir ve izin verilir", async () => {
    await page.context().clearCookies();
    await page.setViewportSize({ width: 360, height: 780 });
    site.chooseInGoogle({ sub: "3003", email: `${"uzunbirad".repeat(6)}@example.com` });
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await heading("Beslenme Takibi");
    expect(await tabStops(page, 1)).toEqual(["Google ile devam et"]);
    await page.keyboard.press("Enter");
    await heading("Başlamadan önce");
    expect(await slidesSideways(page)).toBe(false);
    expect(await page.getByRole("button", { name: "Devam et" }).isDisabled()).toBe(true);
    // Metin, iki kutu ve cümledeki bağlantı.
    expect((await tabStops(page, 4)).filter((stop) => stop.includes("odağı görünmüyor"))).toEqual([]);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("Enter");
    await heading("Erişim izni isteniyor");
    expect(await slidesSideways(page)).toBe(false);
    expect((await tabStops(page, 4)).map((stop) => stop.replace("\n", " "))).toEqual(["Başka hesapla gir", "Gizlilik (yeni sekmede)", "İzin ver", "Reddet"]);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await claude.returned();
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test.each([
    ["farklıysa", { clientHost: "claude.ai", redirectHost: "kotu.example" }, ["claude.ai", "kotu.example"], "Okudukları Claude’un şirketi Anthropic’e gider."],
    ["isteyen bilinmiyorsa", { clientHost: null, redirectHost: "kotu.example" }, ["Bilinmiyor", "kotu.example"], "Okudukları isteyen uygulamaya gider."],
    // Kendine Claude diyen yabancı uygulama için de Anthropic yazılmaz.
    ["Claude değilse", { clientHost: "claude.ai.example", redirectHost: "kotu.example" }, ["claude.ai.example", "kotu.example"], "Okudukları isteyen uygulamaya gider."],
  ])("erişimin gideceği adres isteyenden %s ikisi de yazar", async (_, answer, lines, goesTo) => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.route("**/api/consent?**", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), ...answer } });
    });
    await page.goto(claude.address);
    await withGoogle();
    await heading("Erişim izni isteniyor");
    const shown = (await page.locator("main").innerText()).split("\n");
    for (const line of [...lines, "Kendini “Claude” olarak tanıtıyor", "İzin verirsen erişim şu adrese gönderilir"]) expect(shown).toContain(line);
    expect(shown.find((line) => line.startsWith("Okudukları"))).toContain(goesTo);
    await page.unroute("**/api/consent?**");
  });

  test("başka hesapla gir: aynı isteğin onayına dönülür ve seçilen hesap bağlanır", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await withGoogle();
    await heading("Erişim izni isteniyor");
    const request = new URL(page.url()).searchParams.get("state");
    site.chooseInGoogle(OTHER);
    await page.getByRole("link", { name: "Başka hesapla gir" }).click();
    await withGoogle();
    await page.getByText(OTHER.email).waitFor();
    expect(await page.locator("main").innerText()).not.toContain(DENIZ.email);
    expect(new URL(page.url()).searchParams.get("state")).toBe(request);
    await click("İzin ver");
    await claude.returned();
    await (await claude.connect()).close();
    await page.goto(appUrl);
    await heading("Bugün");
    expect(await signedInEmail()).toBe(OTHER.email);
  });

  test("onay sayfası açıkken başka sekmede hesap değişirse izin gitmez, sayfa şimdiki hesabı gösterir", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await withGoogle();
    await page.getByText(DENIZ.email).waitFor();
    site.chooseInGoogle(OTHER);
    const tab = await page.context().newPage();
    await tab.goto(`${appUrl}/giris`);
    await tab.getByRole("button", { name: "Google ile devam et" }).click();
    await tab.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
    await tab.close();
    await click("İzin ver");
    expect(await alertText()).toContain("başka bir hesaba geçilmiş");
    await page.getByText(OTHER.email).waitFor();
    await click("İzin ver");
    await claude.returned();
  });

  test("adresi değiştirilmiş istekle Google'a gidilmez", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await heading("Beslenme Takibi");
    await page.goto(page.url().replace(/scope=[^&]*/, "scope=nutrition%3Aread"));
    await heading("Beslenme Takibi");
    await withGoogle();
    expect(await alertText()).toBe("Bağlantı isteğinin süresi dolmuş. Claude’dan yeniden bağlan.");
  });
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
