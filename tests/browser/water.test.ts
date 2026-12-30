import type { Page, Route } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";
import { TODAY, waterOn } from "./water-card.ts";
import { clear, drink, eat, goals } from "./week-sample.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

let ui: ReturnType<typeof waterOn>;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site);
  ui = waterOn(page, site, claude);
});
afterAll(async () => {
  await claude?.close();
  await site?.close();
});
beforeEach(async () => {
  await page.unrouteAll();
  await clear(claude);
});

test("boş günde tek dokunuş 250 ml yazar, yeniden yüklenince de durur; geri alınca sıfırdır", async () => {
  await goals(claude, ["water", 2000, "min", "2026-12-01"]);
  await ui.open();
  await page.getByText("Bu günde kayıt yok.", { exact: true }).waitFor();
  expect(await ui.card().innerText()).toMatch(/^0\s+litre su\s+günlük hedef 2 litre\s+250 ml$/);
  expect(await ui.filled()).toBe("0");

  await ui.quick().click();
  await ui.says("2 litre hedefin %13’ü");
  expect(await ui.dialog().count()).toBe(0);
  expect(await ui.opener().innerText()).toMatch(/^0,25\s+litre su/);
  expect(await ui.notice().innerText()).toMatch(/^Su eklendi: 250 ml\s+Geri al$/);
  expect(await ui.drinks()).toMatchObject([{ amount_ml: 250, created_by: "manual", day: TODAY, drunk_at: expect.stringMatching(/^2026-12-19T/) }]);
  // Su yazılmış güne "kayıt yok" denmez.
  await page.getByText("Bu günde yemek kaydı yok.", { exact: true }).waitFor();

  await page.reload();
  await ui.says("2 litre hedefin %13’ü");
  await ui.quick().click();
  await ui.says("2 litre hedefin %25’i");
  await ui.notice().getByRole("button", { name: "Geri al" }).click();
  await ui.notice().getByText("Geri alındı: 250 ml su", { exact: true }).waitFor();
  await ui.says("2 litre hedefin %13’ü");
  expect(await ui.drinks()).toHaveLength(1);
});

test("yavaş bağlantıda üç dokunuş üç bardaktır, tek dokunuş bir; istekler sırayla gider", async () => {
  await ui.open();
  let running = 0;
  let together = 0;
  let delay = 500;
  await page.route("**/api/water", async (route) => {
    together = Math.max(together, ++running);
    await new Promise((resolve) => setTimeout(resolve, delay));
    running--;
    await route.continue();
  });
  for (let tap = 0; tap < 3; tap++) await ui.quick().click();
  await ui.says("Ekleniyor: 3 × 250 ml");
  await ui.says("Hedef koy");
  expect(await ui.opener().innerText()).toMatch(/^0,75\s/);
  expect(await ui.drinks()).toHaveLength(3);
  expect(together).toBe(1);

  delay = 1200;
  await ui.quick().click();
  await ui.says("Ekleniyor…");
  await ui.says("Hedef koy");
  expect(await ui.drinks()).toHaveLength(4);
});

test("bağlantı koparsa dokunuşlar kaybolmaz; yanıtı yolda kaybolan su ikinci kez yazılmaz", async () => {
  await ui.open();
  let broken = true;
  const lose = async (route: Route) => {
    if (!broken) return route.continue();
    // Sunucu yazar, yanıt telefona ulaşmaz.
    await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await route.abort();
  };
  await page.route("**/api/water", lose);
  await ui.quick().click();
  await ui.quick().click();
  await ui.notice().getByText("2 su kaydı eklenemedi", { exact: true }).waitFor();
  expect(await ui.notice().innerText()).toContain("Sunucuya ulaşılamadı.");
  broken = false;
  // Yeni dokunuş da bekleyenleri önüne alıp gönderir.
  await ui.quick().click();
  await expect.poll(async () => (await ui.opener().innerText()).split("\n")[0]).toMatch(/^0,75/);
  expect(await ui.drinks()).toHaveLength(3);

  broken = true;
  await ui.quick().click();
  await ui.notice().getByText("Su eklenemedi: 250 ml", { exact: true }).waitFor();
  broken = false;
  await ui.notice().getByRole("button", { name: "Yeniden dene" }).click();
  await ui.notice().getByText("Su eklendi: 250 ml", { exact: true }).waitFor();
  expect(await ui.drinks()).toHaveLength(4);
});

test("gönderilemeyen sudan vazgeçilince sayfa sunucudakini gösterir, sonraki dokunuş yalnızca kendisini yazar", async () => {
  await ui.open();
  await page.route("**/api/water", (route) => route.abort());
  await ui.quick().click();
  await ui.notice().getByRole("button", { name: "Kapat" }).click();
  await ui.notice().waitFor({ state: "detached" });
  await page.unrouteAll();
  await ui.quick().click();
  await ui.notice().getByText("Su eklendi: 250 ml", { exact: true }).waitFor();
  // Bırakılmış istek ardından gidecek olsaydı şimdi giderdi.
  await page.waitForLoadState("networkidle");
  expect(await ui.drinks()).toHaveLength(1);
});

test("sunucunun reddettiği su yeniden denenmez, nedeni yazar", async () => {
  await ui.open();
  await page.route("**/api/water", (route) =>
    route.fulfill({ status: 400, json: { code: "invalid_input", problems: [{ field: "drinks", expected: "için yer kalmadı: hesap başına en çok 50000 su kaydı tutulabilir", message: "" }] } }),
  );
  await ui.quick().click();
  await ui.notice().getByText("Hesabında yer kalmadı: en çok 50.000 su kaydı tutulabilir.").waitFor();
  expect(await ui.notice().getByRole("button", { name: "Yeniden dene" }).count()).toBe(0);
  await page.unrouteAll();
  await ui.quick().click();
  await ui.notice().getByText("Su eklendi: 250 ml", { exact: true }).waitFor();
  // Bırakılmış istek ardından gidecek olsaydı şimdi giderdi.
  await page.waitForLoadState("networkidle");
  expect(await ui.drinks()).toHaveLength(1);
});

test("cümle hedefin türüne göredir", async () => {
  await drink(claude, TODAY, 1000, 250);
  const cases = [
    [2000, "min", "2 litre hedefin %63’ü", "9"],
    [1250, "min", "1,25 litre hedef tamam", "14"],
    [2000, "max", "2 litre sınırın %63’ü", "9"],
    [1250, "max", "1,25 litre sınırın %100’ü", "14"],
    [1000, "max", "1 litre sınır aşıldı", "14"],
    [2000, "around", "2 litre hedefin %63’ü", "9"],
    [1300, "around", "1,3 litre hedef tamam", "13"],
    [1000, "around", "1 litre hedef aşıldı", "14"],
  ] as const;
  for (const [amount, type, text, rows] of cases) {
    await goals(claude, ["water", amount, type, TODAY]);
    await ui.open();
    await ui.says(text);
    expect(await ui.filled(), text).toBe(rows);
  }
  await claude.me.db.$client.query("delete from water");
  await goals(claude, ["water", 2000, "max", TODAY]);
  await ui.open();
  await ui.says("günlük sınır 2 litre");
});

test("eski güne saatsiz ekler; ileri günde ekler ve uyarır", async () => {
  await ui.open("/app?day=2026-12-10");
  await ui.quick().click();
  await ui.notice().getByText("Su eklendi: 250 ml", { exact: true }).waitFor();
  expect(await ui.drinks("2026-12-10")).toMatchObject([{ amount_ml: 250, drunk_at: null }]);
  await ui.open("/app?day=2026-12-21");
  await ui.quick().click();
  await ui.notice().getByText("Kayıt ileri bir güne yazıldı.").waitFor();
  expect(await ui.drinks("2026-12-21")).toMatchObject([{ amount_ml: 250, drunk_at: null }]);
  expect(await ui.drinks()).toEqual([]);
});

test("Bugün'ün besin listelerinde su yoktur ve eksik sayısına girmez", async () => {
  await goals(claude, ["water", 2000, "min", "2026-12-01"], ["iron", 18, "min", "2026-12-01"], ["calcium", 1000, "min", "2026-12-01"]);
  await eat(claude, TODAY, { energy: 500, iron: 1, calcium: 10 });
  await drink(claude, TODAY, 250);
  await ui.open();
  const list = page.getByRole("region", { name: "Dikkat çekenler" });
  expect(await list.getByRole("listitem").evaluateAll((rows) => rows.map((row) => row.getAttribute("aria-label")))).toEqual(["Kalsiyum", "Demir"]);
  const all = list.getByRole("button", { name: /^Tüm besinler/ });
  expect(await all.innerText()).toBe("Tüm besinler");
  await all.click();
  const open_ = page.getByRole("region", { name: "Tüm besinler" });
  expect(await open_.getByRole("listitem", { name: "Kafein", exact: true }).count()).toBe(1);
  expect(await open_.getByRole("listitem", { name: "Su", exact: true }).count()).toBe(0);
});

test("klavyeyle: önce pencereyi açan alan, sonra ekleme düğmesi; pencere kapanınca odak döner", async () => {
  await ui.open();
  await ui.opener().focus();
  await page.keyboard.press("Tab");
  expect(await ui.quick().evaluate((element) => element.matches(":focus"))).toBe(true);
  await page.keyboard.press("Enter");
  await ui.notice().getByText("Su eklendi: 250 ml", { exact: true }).waitFor();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await ui.dialog().waitFor();
  await page.keyboard.press("Escape");
  await ui.dialog().waitFor({ state: "detached" });
  expect(await ui.opener().evaluate((element) => element.matches(":focus"))).toBe(true);
  // Düğmeler iç içe değildir.
  expect(await page.locator("button button").count()).toBe(0);
});

test("kartın her yeri pencereyi açar: bardağın solu, düğmenin üstü", async () => {
  await ui.open();
  const box = (await ui.card().boundingBox())!;
  for (const [x, y] of [[9, 9], [box.width - 10, 8], [box.width / 2, box.height - 4]] as const) {
    await ui.card().click({ position: { x, y } });
    await ui.dialog().waitFor();
    await page.keyboard.press("Escape");
    await ui.dialog().waitFor({ state: "detached" });
  }
  expect(await ui.drinks()).toEqual([]);
});

test("sayfa öne gelince Claude'un yazdığı su görünür", async () => {
  await ui.open();
  await drink(claude, TODAY, 750);
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await ui.card().getByText("0,75", { exact: true }).waitFor();
});

test("su kartında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
