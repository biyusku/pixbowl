import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createPasswordCode } from "../../src/server/auth/new-password.ts";
import { openPool } from "../../src/server/db/client.ts";
import { CONTROLLER } from "../controller.ts";
import { CLAUDE_CODE_CLIENT } from "../helpers.ts";
import { type Asker, askToConnect, catchReturns, CHATGPT, CLAUDE } from "./assistants.ts";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import { DENIZ, enter, openSite, PASSWORD, type Person, requestsDuring, type Site } from "./site.ts";

/** Hesabı hazır olan ikinci kişi. */
const OTHER: Person = { key: "3002", email: "baska@example.com" };

let site: Site;
let page: Page;
let appUrl: string;

const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const click = (name: string) => page.getByRole("button", { name }).click();
/** Açık olan giriş sayfasından girer. */
const signIn = (email = DENIZ.email) => enter(page, email);
const activeText = () => page.evaluate<string>("document.activeElement.innerText");
const alertText = () => page.getByRole("alert").innerText();
/** Rıza sayfasındaki iki kutuyu işaretleyip ilerler. */
async function consent() {
  await heading("Başlamadan önce");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await click("Devam et");
}
/** Oturumu kapalı bir tarayıcı. */
async function arrive(path = "/app/login") {
  await page.context().clearCookies();
  await page.goto(`${appUrl}${path}`);
  await heading(path.startsWith("/app/signup") ? "Hesap aç" : "Giriş yap");
}
const signedInEmail = () =>
  page.evaluate<string | undefined>("fetch('/api/auth/get-session').then((response) => response.json()).then((session) => session?.user.email)");

beforeAll(async () => {
  site = await openSite();
  ({ page, appUrl } = site);
  await site.startServer();
  await site.addAccount(DENIZ);
  await site.addAccount(OTHER);
  await catchReturns(page);
  await page.route("http://localhost:53817/callback**", (route) => route.fulfill({ body: "geri döndü" }));
});

afterAll(() => site?.close());

test("e-posta ve parolayla girince Bugün açılır; oturumsuz her sayfa girişe gider", async () => {
  await arrive();
  await signIn();
  await heading("Bugün");
  expect(await signedInEmail()).toBe(DENIZ.email);

  await page.goto(`${appUrl}/app/account`);
  await click("Çıkış yap");
  await heading("Giriş yap");
  expect(await page.context().cookies()).toEqual([]);
  for (const path of ["/app/week", "/app/targets", "/app/history", "/app/start", "/app/calculate", "/app/connect"]) {
    await page.goto(`${appUrl}${path}`);
    await heading("Giriş yap");
    expect(new URL(page.url()).pathname, path).toBe("/app/login");
    expect(await page.getByRole("heading").count(), path).toBe(1);
  }
});

describe("tanıtım", () => {
  const shown = ["Pixbowl", "Yazman yeter", "Günün burada", "Verin senin"];

  test("oturumu olmayana ana adreste açılır, veri çekmez; Gizlilik'e gidip dönülür", async () => {
    await page.context().clearCookies();
    const requests = await requestsDuring(page, async () => {
      await page.goto(`${appUrl}/app`);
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
    expect(new URL(page.url()).pathname).toBe("/app");
  });

  test("üstteki ve alttaki bağlantılar hesap açmaya ve girişe götürür; geri tuşu tanıtıma döner", async () => {
    await page.context().clearCookies();
    for (const [name, title] of [["Ücretsiz hesap aç", "Hesap aç"], ["Giriş yap", "Giriş yap"], ["Hesap aç", "Hesap aç"]] as const) {
      await page.goto(`${appUrl}/app`);
      await page.getByRole("link", { name, exact: true }).click();
      await heading(title);
      await page.goBack();
      await heading("Verin senin");
    }
  });

  test("çerezi duran ama oturumu bitmiş kişi girişe gider", async () => {
    await arrive();
    await signIn();
    await heading("Bugün");
    const [cookie] = (await page.context().cookies()).filter(({ name }) => name.includes("session_token"));
    await page.context().clearCookies();
    await page.context().addCookies([{ ...cookie!, value: "gecersiz" }]);
    await page.goto(`${appUrl}/app`);
    await heading("Giriş yap");
    expect(new URL(page.url()).pathname).toBe("/app/login");
  });

  test.each([360, 390])("%s px'te ve iki kat yazıda yatay kaymaz; klavyeyle gezilir", async (width) => {
    await page.context().clearCookies();
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`${appUrl}/app`);
    await heading("Pixbowl");
    expect(await tabStops(page, 4)).toEqual(["Ücretsiz hesap aç", "Giriş yap", "Gizlilik", "Hesap aç"]);
    expect(await slidesSideways(page)).toBe(false);
    await page.evaluate("document.documentElement.style.fontSize = '200%'");
    expect(await slidesSideways(page)).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("başlık, açıklama ve paylaşım görseli yazılı; görsel açılır", async () => {
    await page.goto(`${appUrl}/app`);
    expect(await page.title()).toBe("Pixbowl");
    const meta = (name: string) => page.locator(`meta[name="${name}"], meta[property="${name}"]`).getAttribute("content");
    expect(await meta("description")).toContain("Ne yediğini AI asistanına yaz.");
    expect(await meta("og:image")).toBe(`${appUrl}/share.png`);
    const image = await page.request.get(`${appUrl}/share.png`);
    expect([image.status(), image.headers()["content-type"]]).toEqual([200, "image/png"]);
  });
});

test("aydınlatma metni oturumsuz açılır, işleyeni ve adresini söyler; geri düğmesi Claude'un isteğini kaybetmez", async () => {
  await arrive("/app/login?client_id=x&sig=imza");
  await page.getByRole("link", { name: "Gizlilik" }).click();
  await heading("Gizlilik");
  const text = await page.locator("main").innerText();
  expect(text).toContain(`Verinin sorumlusu ${CONTROLLER.CONTROLLER_NAME}.`);
  expect(await page.getByRole("link", { name: CONTROLLER.CONTACT_EMAIL }).first().getAttribute("href")).toBe(`mailto:${CONTROLLER.CONTACT_EMAIL}`);
  expect(text).not.toMatch(/[{}]/);
  expect(text).toMatch(/Bu metin \d+ \p{L}+ \d{4} tarihlidir/u);
  await click("Geri");
  await heading("Giriş yap");
  expect(page.url()).toBe(`${appUrl}/app/login?client_id=x&sig=imza`);

  // Adresi elle yazan kişinin döneceği sayfa yoktur, ana sayfaya gider.
  await page.goto(`${appUrl}/privacy`);
  await heading("Gizlilik");
  await click("Geri");
  await heading("Pixbowl");
});

test("kabuk: sayfalar arasında gezilir, sunucu yeniden başlayınca oturum açık kalır", async () => {
  await arrive();
  await signIn();
  await heading("Bugün");
  const tab = (name: string) => page.getByRole("navigation").getByRole("link", { name });
  expect(await tab("Bugün").getAttribute("aria-current")).toBe("page");
  await tab("Hesap").click();
  await heading("Hesap");
  expect(new URL(page.url()).pathname).toBe("/app/account");
  expect(await tab("Hesap").getAttribute("aria-current")).toBe("page");
  await page.goBack();
  await heading("Bugün");
  await page.goto(`${appUrl}/app/account`);
  await heading("Hesap");

  // Oturum veritabanındadır; sunucu yeniden başlayınca da açık kalır.
  expect(await site.stopServer()).toBe(0);
  await site.startServer();
  await page.goto(`${appUrl}/app`);
  await heading("Bugün");
});

describe("hesap açma ve giriş", () => {
  const box = (name: string) => page.getByLabel(name, { exact: true });
  const fontSize = (name: string) => page.evaluate<string>(`getComputedStyle(document.querySelector("input[name=${name === "Parola" ? "password" : "email"}]")).fontSize`);
  const NEW = "Yeni.Kisi@Example.com";

  test("hesap açılır, ilk açılışa geçilir; çıkıp aynı parolayla, harfi farklı e-postayla da girilir", async () => {
    await arrive("/app/signup");
    expect(await decorations(page)).toEqual([]);
    const text = await page.locator("main").innerText();
    expect(text).toContain("Parolanı unutursan hesabını bu adresle geri alırsın.");
    expect(text).toContain("En az 8 karakter.");
    await enter(page, `  ${NEW} `, { button: "Hesap aç" });
    await consent();
    await heading("Hedeflerin için");
    expect(await signedInEmail()).toBe("yeni.kisi@example.com");
    // E-posta da parola da tarayıcıda saklanmaz.
    expect(await page.evaluate("localStorage.length + sessionStorage.length")).toBe(0);

    await arrive();
    await signIn("YENI.kisi@example.com");
    await heading("Hedeflerin için");
  });

  test("var olan e-posta kutusunun altında söylenir; oradan girişe geçince e-posta yazılı gelir", async () => {
    await arrive("/app/signup?client_id=x&sig=imza");
    await page.route("**/api/auth/sign-up/email", (route) => route.fulfill({ status: 409, json: { code: "email_taken", field: "email", message: "Bu e-postayla bir hesap var." } }));
    await enter(page, DENIZ.email, { button: "Hesap aç" });
    expect(await alertText()).toBe("Bu e-postayla bir hesap var. Giriş yap");
    expect(await activeText()).toBe("Bu e-postayla bir hesap var. Giriş yap");
    expect(await box("E-posta").getAttribute("aria-invalid")).toBe("true");
    await page.unroute("**/api/auth/sign-up/email");
    await page.getByRole("alert").getByRole("link", { name: "Giriş yap" }).click();
    await heading("Giriş yap");
    // Claude'un isteği iki sayfa arasında adreste taşınır, e-posta adrese yazılmaz.
    expect(page.url()).toBe(`${appUrl}/app/login?client_id=x&sig=imza`);
    expect(await box("E-posta").inputValue()).toBe(DENIZ.email);
    expect(await box("Parola").inputValue()).toBe("");
    await page.getByRole("link", { name: "Hesap aç" }).click();
    await heading("Hesap aç");
    expect(page.url()).toBe(`${appUrl}/app/signup?client_id=x&sig=imza`);

    await arrive("/app/signup");
    await enter(page, DENIZ.email.toUpperCase(), { button: "Hesap aç" });
    expect(await alertText()).toBe("Bu e-postayla bir hesap var. Giriş yap");
  });

  test("zayıf parola kutusunun altında söylenir, yazılanlar durur, düzeltince hesap açılır", async () => {
    await arrive("/app/signup");
    for (const [password, message] of [["kısa", /en az 8 karakter/i], ["12345678", /./], ["duzelten@example.com", /./]] as const) {
      await enter(page, "duzelten@example.com", { button: "Hesap aç", password });
      await page.locator("[role=alert]:focus").waitFor();
      expect(await alertText()).toMatch(message);
      expect(await box("Parola").getAttribute("aria-invalid")).toBe("true");
      expect([await box("E-posta").inputValue(), await box("Parola").inputValue()]).toEqual(["duzelten@example.com", password]);
    }
    await enter(page, "e-posta değil", { button: "Hesap aç" });
    await page.locator("input[name=email][aria-invalid=true]").waitFor();
    expect(await activeText()).toBe(await alertText());
    await enter(page, "duzelten@example.com", { button: "Hesap aç" });
    await heading("Başlamadan önce");
  });

  test("yanlış parola ile olmayan hesap aynı sözü duyar; yazılanlar durur, yenilenen sayfada eski hata durmaz", async () => {
    await arrive();
    for (const [email, password] of [[DENIZ.email, "yanlış parola"], ["hic-yok@example.com", PASSWORD]] as const) {
      await enter(page, email, { password });
      await page.locator("[role=alert]:focus").waitFor();
      expect(await alertText()).toBe("E-posta ya da parola yanlış.");
      expect([await box("E-posta").inputValue(), await box("Parola").inputValue()]).toEqual([email, password]);
    }
    expect(await signedInEmail()).toBeUndefined();
    // Adresteki söz gösterilmez; yalnızca sunucunun kendi hatası tanınır.
    await page.goto(`${appUrl}/app/login?error=${encodeURIComponent("Şu adrese git: kötü.example")}`);
    await heading("Giriş yap");
    expect(await page.getByRole("alert").count()).toBe(0);
    await page.goto(`${appUrl}/app/login?error=too_many_requests`);
    expect(await alertText()).toContain("Kısa sürede çok fazla deneme oldu.");
    expect(page.url()).toBe(`${appUrl}/app/login`);
    await page.reload();
    await heading("Giriş yap");
    expect(await page.getByRole("alert").count()).toBe(0);
  });

  test("sunucuya ulaşılamazsa söylenir, düğme yeniden basılabilir kalır", async () => {
    await arrive();
    await page.context().setOffline(true);
    await signIn();
    expect(await alertText()).toBe("Sunucuya ulaşılamadı. Bağlantını denetleyip yeniden dene.");
    await page.context().setOffline(false);
    await click("Giriş yap");
    await heading("Bugün");
  });

  test("kutular parola yöneticilerine göredir, parola yapıştırılır ve gösterilir, Enter gönderir", async () => {
    for (const [path, autocomplete] of [["/app/login", "current-password"], ["/app/signup", "new-password"]] as const) {
      await arrive(path);
      const attributes = (name: string) => box(name).evaluate((input) => ["type", "name", "autocomplete"].map((key) => (input as unknown as { getAttribute: (key: string) => string }).getAttribute(key)));
      expect(await attributes("E-posta")).toEqual(["email", "email", "email"]);
      expect(await attributes("Parola")).toEqual(["password", "password", autocomplete]);
      // Betik yüklenmeden gönderilirse parola adrese yazılmasın.
      expect(await page.locator("form").getAttribute("method")).toBe("post");
      for (const name of ["E-posta", "Parola"]) expect(parseFloat(await fontSize(name))).toBeGreaterThanOrEqual(16);
    }
    await arrive();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: appUrl });
    await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(PASSWORD)})`);
    await box("E-posta").fill(DENIZ.email);
    await box("Parola").focus();
    await page.keyboard.press("Control+V");
    await page.getByRole("button", { name: "Parola: Göster" }).click();
    expect([await box("Parola").getAttribute("type"), await box("Parola").inputValue()]).toEqual(["text", PASSWORD]);
    await page.getByRole("button", { name: "Parola: Gizle" }).click();
    expect(await box("Parola").getAttribute("type")).toBe("password");
    // Yanıt gelmeden yeniden basılan Enter ikinci kez göndermez.
    let sent = 0;
    await page.route("**/api/auth/sign-in/email", async (route) => {
      sent++;
      await new Promise((resolve) => setTimeout(resolve, 200));
      await route.continue();
    });
    await box("Parola").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await heading("Bugün");
    expect(sent).toBe(1);
    await page.unroute("**/api/auth/sign-in/email");
  });

  test.each([360, 390])("telefon klavyesi açıkken (%s×640 ve altı) düğmeye ve iletiye kaydırarak ulaşılır; yazı iki katken de taşmaz", async (width) => {
    for (const height of [640, 340]) {
      await page.setViewportSize({ width, height });
      for (const path of ["/app/login", "/app/signup?sig=x"]) {
        await arrive(path);
        const submit = page.locator("main form [type=submit]");
        await submit.scrollIntoViewIfNeeded();
        const { y, height: tall } = (await submit.boundingBox())!;
        expect([y >= 0, y + tall <= height], `${path} ${height}`).toEqual([true, true]);
        // Üstünde başka bir şey durmaz: dokunuş düğmeye gider.
        await submit.click({ trial: true });
        await page.evaluate("document.documentElement.style.fontSize = '200%'");
        expect(await slidesSideways(page), path).toBe(false);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("klavyeyle sırayla gezilir", async () => {
    await arrive("/app/signup");
    expect(await tabStops(page, 6)).toEqual([" (odağı görünmüyor)", " (odağı görünmüyor)", "Parola: Göster", "Hesap aç", "Giriş yap", "Gizlilik"]);
    // Kutuların odağı kendi çerçevelerindedir.
    for (const name of ["E-posta", "Parola"]) {
      await box(name).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      expect(await page.evaluate("getComputedStyle(document.activeElement.parentElement).outlineStyle"), name).toBe("solid");
    }
  });
});

describe("parolamı unuttum", () => {
  const db = () => openPool(site.databaseUrl, { max: 1 });
  /** İşletenin komutunun yazdığı bağlantı. */
  async function linkFor(email: string) {
    const pool = db();
    const code = await createPasswordCode(pool, email);
    await pool.$client.end();
    return `${appUrl}/app/reset-password#${code}`;
  }
  const newPassword = () => page.getByLabel("Yeni parola", { exact: true });
  const LOST = "unutan@example.com";
  const HOW = `Hesabının e-postasından ${CONTROLLER.CONTACT_EMAIL} adresine “Parolamı unuttum” diye yaz.`;

  test("giriş sayfasında ne yapılacağı açılır; klavyeyle de açılıp kapanır, iki kat yazıda taşmaz", async () => {
    await arrive("/app/login?client_id=x&sig=imza");
    const button = page.getByRole("button", { name: "Parolamı unuttum" });
    expect(await button.getAttribute("aria-expanded")).toBe("false");
    expect(await page.getByText(HOW).isVisible()).toBe(false);
    await button.focus();
    await page.keyboard.press("Enter");
    expect(await button.getAttribute("aria-expanded")).toBe("true");
    await page.getByText(HOW).waitFor();
    expect(await page.getByRole("link", { name: CONTROLLER.CONTACT_EMAIL }).getAttribute("href")).toBe(`mailto:${CONTROLLER.CONTACT_EMAIL}`);
    expect(page.url()).toBe(`${appUrl}/app/login?client_id=x&sig=imza`);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate("document.documentElement.style.fontSize = '200%'");
    expect(await slidesSideways(page)).toBe(false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.keyboard.press("Enter");
    expect(await page.getByText(HOW).isVisible()).toBe(false);
  });

  test("bağlantı açılır, zayıf parola söylenir, yenisi yazılınca girilir; kod sunucuya adreste gitmez, ikinci kez geçmez", async () => {
    await site.addAccount({ key: "4001", email: LOST });
    const link = await linkFor(LOST);
    const urls: string[] = [];
    page.on("request", (request) => void urls.push(request.url()));
    await page.context().clearCookies();
    await page.goto(link);
    await page.getByText(LOST).waitFor();
    expect(await decorations(page)).toEqual([]);
    expect(await newPassword().getAttribute("autocomplete")).toBe("new-password");
    expect(await page.locator("form").getAttribute("method")).toBe("post");
    await newPassword().fill("12345678");
    await click("Kaydet ve gir");
    await page.locator("[role=alert]:focus").waitFor();
    expect(await newPassword().inputValue()).toBe("12345678");
    await newPassword().fill("yepyeni bir parola");
    await page.keyboard.press("Enter");
    await heading("Bugün");
    expect(await signedInEmail()).toBe(LOST);
    const code = link.split("#")[1]!;
    // Sayfanın adresi `#` bölümüyle birlikte bildirilir; sunucuya giden kısmı ondan öncesidir.
    expect(urls.filter((url) => url.split("#")[0]!.includes(code))).toEqual([]);

    await page.goto(link);
    await page.getByText("Bu bağlantı artık geçmiyor").waitFor();
    await page.getByText(HOW).waitFor();
    // Aynı sekmeye yapıştırılan yeni bağlantı sayfa yenilenmeden açılır.
    await page.evaluate(`location.href = ${JSON.stringify(await linkFor(LOST))}`);
    await newPassword().waitFor();
    // Açık formun üstüne geçmeyen bağlantı yapıştırılırsa form kalmaz.
    await page.evaluate("location.hash = 'uydurma'");
    await page.getByText("Bu bağlantı artık geçmiyor").waitFor();
    expect(await newPassword().count()).toBe(0);
    await page.getByRole("link", { name: "Giriş yap" }).click();
    await heading("Giriş yap");
  });

  test.each([360, 390])("%s×640 ekranda düğmeye ulaşılır; iki kat yazıda ve geçmeyen bağlantıda taşmaz", async (width) => {
    await page.setViewportSize({ width, height: 640 });
    const long = `${"unutkan".repeat(8)}@example.com`;
    await site.addAccount({ key: "4002", email: long });
    for (const address of [await linkFor(long), `${appUrl}/app/reset-password`]) {
      await page.goto("about:blank");
      await page.goto(address);
      await heading("Yeni parola belirle");
      const submit = page.getByRole("button", { name: "Kaydet ve gir" });
      if (address.includes("#")) await submit.click({ trial: true });
      await page.evaluate("document.documentElement.style.fontSize = '200%'");
      expect(await slidesSideways(page), address.split("#")[0]).toBe(false);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("sunucuya ulaşılamazsa söylenir, bağlantı gelince sayfa kendiliğinden açılır", async () => {
    const link = await linkFor(LOST);
    await page.goto(`${appUrl}/app/login`);
    await page.route("**/api/auth/new-password/link", (route) => route.abort());
    await page.evaluate(`history.pushState(null, "", ${JSON.stringify(link)}); dispatchEvent(new PopStateEvent("popstate"))`);
    expect(await alertText()).toContain("Sunucuya ulaşılamadı.");
    await page.unroute("**/api/auth/new-password/link");
    await page.evaluate("dispatchEvent(new Event('online'))");
    await newPassword().waitFor();
  });
});

const claudeAsks = () => askToConnect(page, appUrl);
const CLAUDE_CODE: Asker = { clientId: CLAUDE_CODE_CLIENT.client_id, redirectUrl: "http://localhost:53817/callback" };

describe("Asistan bağlanırken", () => {
  // Giriş sınırının sayacı sunucunun belleğindedir; yukarıdaki girişler buradakilerin hakkını yemesin.
  beforeAll(async () => {
    await site.stopServer();
    await site.startServer();
  });

  test.each([
    ["claude.ai, hesabı olmayan kişi", CLAUDE, "Claude", "claude.ai", { key: "3001", email: "claudedan@example.com" }],
    ["Claude Code, hesabı olan kişi", CLAUDE_CODE, "Claude", "claude.ai", DENIZ],
    ["ChatGPT, hesabı olmayan kişi", CHATGPT, "ChatGPT", "chatgpt.com", { key: "3002", email: "chatgptden@example.com" }],
  ])("%s: giriş, aynı isteğin onayı ve get_meta", async (_, asker, name, host, person) => {
    const redirectHost = new URL(asker.redirectUrl).host;
    await page.context().clearCookies();
    const assistant = await askToConnect(page, appUrl, asker);
    await page.goto(assistant.address);
    await heading("Giriş yap");
    expect(await page.locator("main").innerText()).toContain(`\n${name} hesabına bağlanmak istiyor.`);
    if (person === DENIZ) await signIn();
    else {
      await page.getByRole("link", { name: "Hesap aç" }).click();
      await heading("Hesap aç");
      expect(await page.locator("main").innerText()).toContain(`Hesabını açınca ${name === "Claude" ? "Claude’a" : "ChatGPT’ye"} neye izin vereceğini görürsün.`);
      await enter(page, person.email, { button: "Hesap aç" });
    }
    // Yeni kişiye yalnızca rıza sorulur; asistanın isteği kaybolmadan onaya geçilir.
    if (person !== DENIZ) await consent();
    await heading("Erişim izni isteniyor");
    const text = await page.locator("main").innerText();
    expect(await decorations(page)).toEqual([]);
    expect(text).toContain(person.email);
    // Erişim isteyenin kendisine gidiyorsa tek satır; başka yere gidiyorsa ikisi de ayrı ayrı yazar.
    const elsewhere = redirectHost !== host;
    expect(text.split("\n").filter((line) => line === host)).toHaveLength(1);
    expect(text.includes("İzin verirsen erişim şu adrese gönderilir")).toBe(elsewhere);
    expect(text.split("\n").includes(redirectHost)).toBe(true);
    expect(text.includes("Kendini “Claude Code” olarak tanıtıyor")).toBe(elsewhere);
    for (const line of ["Günlüğünü, hedeflerini ve beden bilgilerini okuma", "Bunlara ekleme yapma, değiştirme ve silme", "Sen siteyi açmasan da bağlı kalma"]) {
      expect(text.split("\n")).toContain(line);
    }
    // Claude Code'un kimliği de Claude'un alan adıyla kanıtlıdır.
    expect(text).toContain(name === "Claude" ? "Okudukları Claude’un şirketi Anthropic’e gider." : "Okudukları ChatGPT’nin şirketi OpenAI’a gider.");
    expect(text).not.toMatch(/nutrition|offline/);
    expect(text.includes("Bağlantıyı az önce kendin başlatmadıysan reddet")).toBe(elsewhere);

    await click("İzin ver");
    await assistant.returned();
    const client = await assistant.connect();
    const { structuredContent } = await client.callTool({ name: "get_meta", arguments: {} });
    expect(structuredContent).toMatchObject({ time_zone: "Europe/Istanbul", day_start: "04:00" });
    await client.close();
    // Aydınlatma metninin sözü: asistanın yolunda da tek çerez, oturumunki.
    expect((await page.context().cookies()).map(({ name }) => name)).toEqual(["better-auth.session_token"]);
  });

  test("listede olmayan istemcinin beyanı da adresi de giriş ve kayıtta yazmaz", async () => {
    await page.context().clearCookies();
    const query = new URLSearchParams({ client_id: "https://claude.ai.kotu.example/client.json", client_name: "Claude", sig: "x" });
    await page.goto(`${appUrl}/app/login?${query}`);
    await page.getByText("AI asistanın hesabına bağlanmak istiyor. Önce giriş yap, sonra neye izin vereceğini görürsün.", { exact: true }).waitFor();
    await page.goto(`${appUrl}/app/signup?${query}`);
    await page.getByText("Hesabını açınca AI asistanına neye izin vereceğini görürsün.", { exact: true }).waitFor();
  });

  test("izin vermeden önce Gizlilik okunur; dönünce aynı istek durur ve izin verilir", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await signIn();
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

  test("yanlış parolada istek kaybolmaz: düzeltince onaya gelir; reddedince Claude'a access_denied döner", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await enter(page, DENIZ.email, { password: "yanlış parola" });
    expect(await alertText()).toBe("E-posta ya da parola yanlış.");
    expect(await page.locator("main").innerText()).toContain("Claude hesabına bağlanmak istiyor.");
    await signIn();
    await heading("Erişim izni isteniyor");
    await click("Reddet");
    await claude.returned();
    expect(new URL(page.url()).searchParams.get("error")).toBe("access_denied");
  });

  test("yalnızca klavyeyle, 360 px'te ve uzun e-postayla da girilir ve izin verilir", async () => {
    await page.context().clearCookies();
    await page.setViewportSize({ width: 360, height: 780 });
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await heading("Giriş yap");
    await page.getByRole("link", { name: "Hesap aç" }).focus();
    await page.keyboard.press("Enter");
    await heading("Hesap aç");
    await page.getByLabel("E-posta", { exact: true }).focus();
    await page.keyboard.type(`${"uzunbirad".repeat(6)}@example.com`);
    await page.keyboard.press("Tab");
    await page.keyboard.type(PASSWORD);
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
    ["farklıysa", { clientHost: "claude.ai", redirectHost: "kotu.example" }, ["claude.ai", "kotu.example", "Kendini “Claude” olarak tanıtıyor"], "Okudukları Claude’un şirketi Anthropic’e gider."],
    ["isteyen bilinmiyorsa", { assistant: null, clientName: null, clientHost: null, redirectHost: "kotu.example" }, ["Bilinmiyor", "kotu.example"], "Okudukları isteyen uygulamaya gider."],
    // Kendine Claude diyen yabancı uygulama için de Anthropic yazılmaz.
    ["Claude değilse", { assistant: null, clientName: null, clientHost: "claude.ai.example", redirectHost: "kotu.example" }, ["claude.ai.example", "kotu.example"], "Okudukları isteyen uygulamaya gider."],
  ])("erişimin gideceği adres isteyenden %s ikisi de yazar", async (_, answer, lines, goesTo) => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.route("**/api/consent?**", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...((await response.json()) as object), ...answer } });
    });
    await page.goto(claude.address);
    await signIn();
    await heading("Erişim izni isteniyor");
    const shown = (await page.locator("main").innerText()).split("\n");
    for (const line of [...lines, "İzin verirsen erişim şu adrese gönderilir"]) expect(shown).toContain(line);
    expect(shown.some((line) => line.startsWith("Kendini"))).toBe(answer.clientHost === "claude.ai");
    expect(shown.find((line) => line.startsWith("Okudukları"))).toContain(goesTo);
    await page.unroute("**/api/consent?**");
  });

  test("başka hesapla gir: aynı isteğin onayına dönülür ve seçilen hesap bağlanır", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await signIn();
    await heading("Erişim izni isteniyor");
    const request = new URL(page.url()).searchParams.get("state");
    await page.getByRole("link", { name: "Başka hesapla gir" }).click();
    await heading("Giriş yap");
    await signIn(OTHER.email);
    await page.getByText(OTHER.email).waitFor();
    expect(await page.locator("main").innerText()).not.toContain(DENIZ.email);
    expect(new URL(page.url()).searchParams.get("state")).toBe(request);
    await click("İzin ver");
    await claude.returned();
    await (await claude.connect()).close();
    await page.goto(`${appUrl}/app`);
    await heading("Bugün");
    expect(await signedInEmail()).toBe(OTHER.email);
  });

  test("onay sayfası açıkken başka sekmede hesap değişirse izin gitmez, sayfa şimdiki hesabı gösterir", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await signIn();
    await page.getByText(DENIZ.email).waitFor();
    const tab = await page.context().newPage();
    await tab.goto(`${appUrl}/app/login`);
    await enter(tab, OTHER.email);
    await tab.getByRole("heading", { name: "Bugün", exact: true }).waitFor();
    await tab.close();
    await click("İzin ver");
    expect(await alertText()).toContain("başka bir hesaba geçilmiş");
    await page.getByText(OTHER.email).waitFor();
    await click("İzin ver");
    await claude.returned();
  });

  test("adresi değiştirilmiş istekle girilmez, hesap da açılmaz", async () => {
    await page.context().clearCookies();
    const claude = await claudeAsks();
    await page.goto(claude.address);
    await heading("Giriş yap");
    await page.goto(page.url().replace(/scope=[^&]*/, "scope=nutrition%3Aread"));
    await heading("Giriş yap");
    await signIn();
    expect(await alertText()).toBe("Bağlantı isteğinin süresi dolmuş. AI asistanından yeniden bağlan.");
    expect(await signedInEmail()).toBeUndefined();
    await page.getByRole("link", { name: "Hesap aç" }).click();
    await enter(page, "acilmayan@example.com", { button: "Hesap aç" });
    expect(await alertText()).toBe("Bağlantı isteğinin süresi dolmuş. AI asistanından yeniden bağlan.");
    await arrive();
    await signIn("acilmayan@example.com");
    expect(await alertText()).toBe("E-posta ya da parola yanlış.");
  });
});

test("sayfalarda betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
