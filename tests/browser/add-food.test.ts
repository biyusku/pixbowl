import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { listEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;
let taps = 0;

const tap = async (role: "button" | "radio" | "checkbox", name: string | RegExp) => {
  // Seçeneğin kendisi gizlidir, kullanıcı yazısına dokunur.
  if (role === "radio") await dialog().getByText(String(name), { exact: true }).click();
  else await dialog().getByRole(role, { name }).click();
  taps++;
};
const dialog = () => page.getByRole("dialog");
/** Miktar kutusu; aynı adlı seçenek (Porsiyon, Gram) radyo düğmesidir. */
const amount = (unit: "Porsiyon" | "Gram") => dialog().getByRole("textbox", { name: unit, exact: true });
const entry = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name, exact: true });
const saved = async () => (await listEntries(claude.me)).entries;
const openAdd = () => page.getByRole("button", { name: "Ekle", exact: true }).click();

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site);
  await claude.addFoods(
    PUMPKIN_SEEDS,
    { name: "Yoğurt", brand: "Sütaş", source: "label", nutrients_per_100g: { energy: 60 } },
    { name: "Zeytinyağı", source: "label", default_portion_g: 10, nutrients_per_100g: { energy: 884 } },
    { name: "Ada çayı", source: "database", nutrients_per_100g: { fiber: 2 } },
  );
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

beforeEach(async () => {
  await claude.me.db.$client.query("delete from entry_nutrients; delete from entries; delete from audit_log where entity = 'entry'");
  await page.goto(`${site.appUrl}/app`);
  await page.getByText("Bu günde kayıt yok.").waitFor();
});

test("kütüphaneden ekleme, açıldıktan sonra en çok üç dokunuştur", async () => {
  await openAdd();
  taps = 0;
  await page.keyboard.type("yogurdu");
  expect(await page.getByLabel("Yiyecek ara").inputValue()).toBe("yogurdu");
  await tap("button", /Yoğurt/);
  await page.keyboard.type("150");
  // Seçilen yiyecek kütüphanedeki 100 gramıyla görünür; site çarpmaz, 150 g'ın kalorisini önceden yazmaz.
  expect(await dialog().textContent()).toMatch(/Yoğurt\s*100 g’da 60 kcal/);
  expect(await dialog().textContent()).not.toContain("90 kcal");
  await tap("radio", "Akşam");
  await tap("button", "Kaydet");
  await entry("Yoğurt").waitFor();
  expect(taps).toBeLessThanOrEqual(3);

  expect(await dialog().count()).toBe(0);
  expect(await entry("Yoğurt").textContent()).toMatch(/^Yoğurt 150 g90 kcal$/);
  expect(await page.getByRole("region", { name: "Günün özeti" }).textContent()).toContain("90");
  expect((await saved())[0]?.eaten_at).toMatch(/^2026-12-19T12:0\d:/);
  expect(await saved()).toMatchObject([
    { grams: 150, meal: "dinner", day: "2026-12-19", source: "label", confidence: "high", created_by: "manual" },
  ]);
  expect((await listChanges(claude.me, { entity: "entry" })).changes).toMatchObject([{ actor: "manual", action: "create" }]);
});

test("arama listesi 100 gramdaki kaloriyi gösterir; bilinmeyen kalori sıfır değil boştur", async () => {
  await openAdd();
  expect(await dialog().getByRole("button", { name: /Yoğurt/ }).innerText()).toMatch(/60 kcal\s+100 g’da/);
  expect(await dialog().getByRole("button", { name: /Zeytinyağı/ }).innerText()).toMatch(/884 kcal\s+100 g’da/);
  expect(await dialog().getByRole("button", { name: /Ada çayı/ }).innerText()).toBe("Ada çayı");
});

test("porsiyonu olan yiyecek 1 porsiyonla açılır, öğün saate göre seçilidir: iki dokunuş yeter", async () => {
  await openAdd();
  taps = 0;
  await tap("button", /Zeytinyağı/);
  expect(await dialog().getByRole("radio", { name: "Porsiyon", exact: true }).isChecked()).toBe(true);
  expect(await amount("Porsiyon").inputValue()).toBe("1");
  expect(await dialog().innerText()).toContain("1 porsiyon 10 g");
  // Gramı sunucu bulur, site çarpmaz.
  const sent = page.waitForRequest((request) => request.method() === "POST");
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  expect(taps).toBe(2);
  const [body] = (await sent).postDataJSON().entries;
  expect(body).toMatchObject({ portions: 1 });
  expect(body).not.toHaveProperty("grams");
  expect(await saved()).toMatchObject([{ grams: 10, meal: "lunch" }]);
});

test("iki buçuk porsiyon yazılır; boş ve belirsiz porsiyon kutusunda söylenir, Gram'a geçince iletisi kalkar", async () => {
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await amount("Porsiyon").fill("");
  await tap("button", "Kaydet");
  await dialog().getByText("Boş bırakılamaz; sıfırdan büyük bir sayı yaz.", { exact: true }).waitFor();
  expect(await amount("Porsiyon").getAttribute("aria-invalid")).toBe("true");
  await tap("radio", "Gram");
  expect(await amount("Gram").getAttribute("aria-invalid")).toBe("false");
  await tap("radio", "Porsiyon");
  await amount("Porsiyon").fill("1.250");
  await tap("button", "Kaydet");
  await dialog().getByText(/1\.250 iki türlü okunabilir/).waitFor();
  await amount("Porsiyon").fill("2,5");
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  expect(await saved()).toMatchObject([{ grams: 25 }]);
});

test("Gram'a dokununca miktar üstüne yazılacak halde seçilidir; ok tuşuyla geçenin odağı seçimde kalır", async () => {
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await tap("radio", "Gram");
  expect(await amount("Gram").inputValue()).toBe("10");
  await page.keyboard.type("15");
  expect(await amount("Gram").inputValue()).toBe("15");
  await dialog().getByRole("radio", { name: "Gram", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  expect(await amount("Porsiyon").inputValue()).toBe("1");
  expect(await page.evaluate<string>("document.activeElement.type")).toBe("radio");
  // Yazılan gram, porsiyona bakıp dönünce durur.
  await page.keyboard.press("ArrowRight");
  expect(await amount("Gram").inputValue()).toBe("15");
});

test("porsiyonu olmayan yiyecekte birim sorulmaz; kabuk yalnızca gramda sorulur ve porsiyona geçince gitmez", async () => {
  await openAdd();
  await tap("button", /Yoğurt/);
  expect(await dialog().getByRole("radio", { name: "Porsiyon", exact: true }).count()).toBe(0);
  expect(await dialog().innerText()).not.toMatch(/porsiyon/i);
  await tap("button", "Değiştir");
  await tap("button", /Kabak çekirdeği/);
  expect(await dialog().getByRole("checkbox", { name: /Kabuğuyla tarttım/ }).count()).toBe(0);
  await tap("radio", "Gram");
  await tap("checkbox", /Kabuğuyla tarttım/);
  await tap("radio", "Porsiyon");
  await tap("button", "Kaydet");
  await entry("Kabak çekirdeği").waitFor();
  expect(await saved()).toMatchObject([{ grams: 30, grams_basis: "eaten", edible_grams: 30 }]);
});

for (const [name, viewport] of [["390", { width: 390, height: 844 }], ["360", { width: 360, height: 740 }], ["uzun", { width: 430, height: 1400 }]] as const) {
  test(`Porsiyon ile Gram arasında geçince pencere ve alttaki kutular oynamaz: ${name}`, async () => {
    await page.setViewportSize(viewport);
    for (const food of [/Kabak çekirdeği/, /Zeytinyağı/]) {
      await openAdd();
      await tap("button", food);
      const places = async () => [await dialog().boundingBox(), await dialog().getByText("Öğün", { exact: true }).boundingBox(), await dialog().getByRole("button", { name: "Kaydet" }).boundingBox()];
      const before = await places();
      await tap("radio", "Gram");
      expect(await places()).toEqual(before);
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize({ width: 390, height: 844 });
  });
}

test("kabuğuyla tartılan yiyecek yenen gram üzerinden hesaplanır; pencere ikisini de gösterir", async () => {
  await openAdd();
  await tap("button", /Kabak çekirdeği/);
  await tap("radio", "Gram");
  await page.keyboard.type("80");
  await tap("checkbox", /Kabuğuyla tarttım/);
  await tap("button", "Kaydet");
  await entry("Kabak çekirdeği").waitFor();
  expect(await entry("Kabak çekirdeği").textContent()).toMatch(/80 g, tahmin321 kcal/);
  await entry("Kabak çekirdeği").getByRole("button").click();
  expect(await dialog().innerText()).toContain("80 g kabuğuyla, yenen 56 g");
  await dialog().getByRole("button", { name: "Kapat" }).click();
  expect(await saved()).toMatchObject([{ edible_grams: 56, confidence: "low" }]);
});

test("kabuğu olmayan yiyecekte kabuk sorulmaz; tahmin edilen gram düşük güvenle yazılır", async () => {
  await openAdd();
  await tap("button", /Yoğurt/);
  expect(await page.getByText("Kabuğuyla tarttım").count()).toBe(0);
  await page.keyboard.type("200");
  await tap("checkbox", "Gramı tahmin ettim");
  await tap("button", "Kaydet");
  await entry("Yoğurt").waitFor();
  expect(await entry("Yoğurt").textContent()).toContain("tahmin");
  expect(await saved()).toMatchObject([{ confidence: "low" }]);
});

test("12,5 ve 12.5 aynı sayıdır", async () => {
  for (const text of ["12,5", "12.5"]) {
    await openAdd();
    await tap("button", /Yoğurt/);
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await dialog().waitFor({ state: "detached" });
  }
  expect((await saved()).map(({ grams }) => grams)).toEqual([12.5, 12.5]);
  expect(await entry("Yoğurt").first().textContent()).toContain("12,5 g");
});

test("1.250 sunucuya gitmeden sorulur; iki okuma da gösterilir", async () => {
  await openAdd();
  await tap("button", /Yoğurt/);
  const grams = page.getByLabel("Gram", { exact: true });
  await grams.fill("1.250");
  const requests: string[] = [];
  const listen = (request: { method: () => string }) => requests.push(request.method());
  page.on("request", listen);
  await tap("button", "Kaydet");
  const question = dialog().getByText(/1\.250 iki türlü okunabilir/);
  await question.waitFor();
  expect(await question.innerText()).toMatch(/1250[\s\S]*1,25/);
  expect(await grams.getAttribute("aria-invalid")).toBe("true");
  expect(await grams.inputValue()).toBe("1.250");
  page.off("request", listen);
  expect(requests).toEqual([]);

  await grams.fill("1,25");
  await tap("button", "Kaydet");
  await dialog().waitFor({ state: "detached" });
  expect((await saved()).at(-1)?.grams).toBe(1.25);
});

test("sunucunun reddettiği form açık kalır; hata kutusunda, içerik yerinde", async () => {
  await openAdd();
  await tap("button", /Yoğurt/);
  const grams = page.getByLabel("Gram", { exact: true });
  // İleti yalnızca ne beklendiğini söyler; alanın koddaki adı ve gelen değer görünmez.
  for (const [text, message] of [
    ["", "Boş bırakılamaz; sıfırdan büyük bir sayı yaz."],
    ["0", "Sıfırdan büyük bir sayı yaz."],
    ["bir avuç", "Sıfırdan büyük bir sayı yaz."],
  ] as const) {
    await grams.fill(text);
    await tap("button", "Kaydet");
    await dialog().getByText(message, { exact: true }).waitFor();
    const note = page.locator(`[id="${await grams.getAttribute("aria-describedby")}"]`);
    expect(await note.innerText()).toBe(message);
    expect(await grams.getAttribute("aria-invalid")).toBe("true");
    expect(await dialog().innerText()).not.toMatch(/grams|gelen|null/);
    expect(await grams.inputValue()).toBe(text);
  }
  expect(await saved()).toEqual([]);
  await grams.fill("100");
  await tap("button", "Kaydet");
  await entry("Yoğurt").waitFor();
  expect(await saved()).toHaveLength(1);
});

test("uyarı veren kayıt yazılır, uyarı kapatılana kadar görünür", async () => {
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await tap("radio", "Gram");
  await page.keyboard.type("400");
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  expect(await page.getByRole("status").innerText()).toContain("Tek kayıtta 3.000 kcal'den fazla; miktarı denetle.");
  await page.getByRole("status").getByRole("button", { name: "Kapat" }).click();
  expect(await page.getByRole("status").count()).toBe(0);
  expect(await saved()).toHaveLength(1);
});

test("çift dokunma ve yanıtı kaybolan istekten sonra yeniden deneme tek kayıt açar", async () => {
  await openAdd();
  await tap("button", /Yoğurt/);
  await page.keyboard.type("100");
  await page.getByRole("button", { name: "Kaydet" }).dblclick();
  await entry("Yoğurt").waitFor();
  expect(await saved()).toHaveLength(1);

  // İstek sunucuya ulaşır ve yazılır ama yanıtı telefona dönmez.
  const sent: string[] = [];
  let lost = 0;
  await page.route("**/api/entries", async (route) => {
    sent.push(`${route.request().headers()["idempotency-key"]} ${route.request().postData()}`);
    if (lost++ > 0) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await tap("button", "Kaydet");
  await dialog().getByText("Sunucuya ulaşılamadı.").waitFor();
  expect(await amount("Porsiyon").inputValue()).toBe("1");
  expect(await saved()).toHaveLength(2);
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  await page.unroute("**/api/entries");
  expect(sent).toHaveLength(2);
  expect(sent[0]).toBe(sent[1]);
  expect(await saved()).toHaveLength(2);

  // Aynı yiyecek bilerek ikinci kez eklenirse ayrı kayıttır.
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await tap("button", "Kaydet");
  await expect.poll(async () => (await saved()).length).toBe(3);
});

test("yazmadan önce başlamış okuma sonradan gelirse yeni kaydı ekrandan silmez", async () => {
  await openAdd();
  await tap("button", /Zeytinyağı/);
  // Sayfa öne gelince başlayan ilk okuma kaydı görmeden yanıtlanır, yanıtı yazmadan sonra ulaşır.
  let answered = () => {};
  let release = () => {};
  const wasAnswered = new Promise<void>((resolve) => (answered = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  const list = /\/api\/entries\?/;
  await page.route(
    list,
    async (route) => {
      const response = await route.fetch();
      answered();
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  const stale = page.waitForRequest(list);
  await page.evaluate("dispatchEvent(new Event('focus'))");
  await wasAnswered;
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  release();
  await (await (await stale).response())?.finished();
  await page.evaluate("new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)))");
  expect(await entry("Zeytinyağı").count()).toBe(1);
  expect(await page.getByRole("region", { name: "Günün özeti" }).textContent()).toContain("88");
});

test("geçmiş bir günde eklenen kayıt o güne, saatsiz yazılır", async () => {
  await page.getByRole("link", { name: "Önceki gün" }).click();
  await page.getByRole("heading", { name: "Dün", level: 1, exact: true }).waitFor();
  await openAdd();
  await tap("button", /Zeytinyağı/);
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
  expect(await entry("Zeytinyağı").innerText()).not.toMatch(/\d\d:\d\d/);
  expect(await saved()).toMatchObject([{ day: "2026-12-18", eaten_at: null }]);
});

test("yiyecek kütüphaneden çıkarılır, eski kaydı durur, bildirimden geri alınır", async () => {
  await openAdd();
  await dialog().getByRole("button", { name: /Zeytinyağı/ }).click();
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await entry("Zeytinyağı").waitFor();

  await openAdd();
  await dialog().getByRole("button", { name: /Zeytinyağı/ }).click();
  // Çıkarma başarısız olursa pencere açık kalır, aynı istek yinelenir.
  let letGo = () => {};
  const checked = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/foods/*", async (route) => { await checked; await route.abort(); }, { times: 1 });
  await dialog().getByRole("button", { name: "Kütüphaneden çıkar" }).click();
  // Çıkarılırken aynı yiyecekten kayıt gönderilemez.
  await dialog().getByRole("button", { name: "Çıkarılıyor…" }).waitFor();
  expect(await dialog().getByRole("button", { name: "Kaydet" }).isDisabled()).toBe(true);
  letGo();
  await dialog().getByText("Sunucuya ulaşılamadı.").waitFor();
  await dialog().getByRole("button", { name: "Kütüphaneden çıkar" }).click();
  await page.getByText("Kütüphaneden çıkarıldı: Zeytinyağı").waitFor();
  expect(await dialog().count()).toBe(0);
  expect(await entry("Zeytinyağı").textContent()).toMatch(/^Zeytinyağı 10 g88 kcal$/);
  await openAdd();
  await dialog().getByRole("button", { name: /Yoğurt/ }).waitFor();
  expect(await dialog().getByRole("button", { name: /Zeytinyağı/ }).count()).toBe(0);
  await dialog().getByRole("button", { name: "Kapat" }).click();

  await page.getByRole("button", { name: "Geri al" }).click();
  await page.getByText("Geri alındı: Zeytinyağı").waitFor();
  expect(await page.getByRole("button", { name: "Geri al" }).count()).toBe(0);
  await openAdd();
  await dialog().getByRole("button", { name: /Zeytinyağı/ }).waitFor();
});

test("bu sırada Claude'un çıkardığı yiyecekten kayıt girilemez, form ne olduğunu söyler", async () => {
  await openAdd();
  await dialog().getByRole("button", { name: /Yoğurt/ }).click();
  await amount("Gram").fill("100");
  await claude.me.db.$client.query("update foods set deleted_at = now() where name = 'Yoğurt'");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByText("Bu yiyecek kütüphaneden çıkarılmış; başka bir yiyecek seç.").waitFor();
  await claude.me.db.$client.query("update foods set deleted_at = null");
});

test("arama bulamayınca söyler; oturum düşmüşse form kaybolmaz", async () => {
  await openAdd();
  await page.keyboard.type("lahmacun");
  await page.getByText("Kütüphanede bulunamadı.").waitFor();
  await page.getByLabel("Yiyecek ara").fill("zeytin");
  await tap("button", /Zeytinyağı/);
  const cookies = await page.context().cookies();
  await page.context().clearCookies();
  await tap("button", "Kaydet");
  await dialog().getByText("Oturumun kapanmış.").waitFor();
  expect(await amount("Porsiyon").inputValue()).toBe("1");
  await page.context().addCookies(cookies);
  await tap("button", "Kaydet");
  await entry("Zeytinyağı").waitFor();
});

test("ekleme sırasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
