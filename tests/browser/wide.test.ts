import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { decorations, slidesSideways, tabStops } from "./plain.ts";
import { decodePng } from "./png.ts";
import { openSite, type Site } from "./site.ts";

// Geniş ekranda giriş, hesap açma ve tanıtım (docs/parca-5d-1.md, 1): resim sol yarıda durur, yazılar sağ yarıda akar.

let site: Site;
let page: Page;

beforeAll(async () => {
  site = await openSite({ deviceScaleFactor: 1 });
  page = site.page;
  await site.startServer();
});
afterAll(() => site?.close());

const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.evaluate("document.fonts.ready");
};
const box = async (locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())!;

const titleSize = () => page.evaluate("getComputedStyle(document.querySelector('h1')).fontSize");

/** Sol yarıda güneşin ve ocaktaki ateşin kapladığı yer, yarının genişliğine ve boyuna oranla. Renkler görselin kendisindendir. */
async function scene(width: number, height: number) {
  const { data, channels } = decodePng(await page.screenshot({ clip: { x: 0, y: 0, width: width / 2, height } }));
  const found = { sun: { left: 1, right: 0, count: 0 }, fire: { top: 1, bottom: 0, count: 0 } };
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width / 2; x += 2) {
      const at = (y * (width / 2) + x) * channels;
      const [r, g, b] = [data[at]!, data[at + 1]!, data[at + 2]!];
      if (r === 255 && g === 224 && b === 154) {
        found.sun = { left: Math.min(found.sun.left, (2 * x) / width), right: Math.max(found.sun.right, (2 * x) / width), count: found.sun.count + 1 };
      }
      if (r === 255 && g === 154 && b === 60) found.fire = { top: Math.min(found.fire.top, y / height), bottom: Math.max(found.fire.bottom, y / height), count: found.fire.count + 1 };
    }
  }
  return found;
}

const SIZES = [[1024, 768], [1280, 800], [1920, 1080], [2560, 1440]] as const;

test.each(SIZES)("%s×%s: güneş ve ocak sol yarıda görünür, yazılar sağ yarının ortasındadır", async (width, height) => {
  await page.setViewportSize({ width, height });
  for (const path of ["/app", "/app/signup", "/app/login"]) {
    await open(path);
    const { sun, fire } = await scene(width, height);
    // Güneşin iki kenarı da resmin içindedir; ateş ekranın dibine yapışmaz, resmin karanlık alt çeyreği altta durmaz.
    expect(sun.count, path).toBeGreaterThan(1000);
    expect([sun.left > 0.4, sun.right < 0.97], path).toEqual([true, true]);
    expect(fire.count, path).toBeGreaterThan(5);
    expect([fire.top > 0.8, fire.bottom < 0.95], path).toEqual([true, true]);

    const button = await box(page.locator("main .bg-ember").first());
    expect(button.width, path).toBe(Math.min(480, width / 2 - 40));
    expect(button.x + button.width / 2, path).toBe(width * 0.75);
    expect(await slidesSideways(page), path).toBe(false);
  }
  // Sitenin adı resmin yanında telefondakinden (34 piksel) büyüktür.
  expect(await titleSize()).toBe("46px");
  // Girişte yazılar dikeyde de ortadadır.
  const [title, last] = [await box(page.getByRole("heading")), await box(page.getByRole("link", { name: "Gizlilik" }))];
  expect(Math.abs(title.y + last.y + last.height - height)).toBeLessThan(40);
});

test.each(SIZES)("%s×%s: tanıtımın ilk ekranında hesap açma düğmesi ve örnek yazışma birlikte görünür; kayınca resim yerinde kalır", async (width, height) => {
  await page.setViewportSize({ width, height });
  await open("/app");
  const reply = await box(page.getByRole("list", { name: "Örnek yazışma" }));
  expect(reply.y + reply.height).toBeLessThan(height);
  const before = await scene(width, height);
  await page.evaluate("scrollTo(0, document.documentElement.scrollHeight)");
  expect(await scene(width, height)).toEqual(before);
});

test("okuma ve klavye sırası telefondakiyle aynıdır", async () => {
  const orders: unknown[] = [];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await open("/app");
    const text = await page.locator("main").innerText();
    orders.push([text, await tabStops(page, 4), await decorations(page)]);
  }
  expect(orders[1]).toEqual(orders[0]);
  expect((orders[1] as [string, string[], string[]]).slice(1)).toEqual([["Ücretsiz hesap aç", "Giriş yap", "Gizlilik", "Hesap aç"], []]);
});

test("Claude'un ne olduğu ve ücretsiz hesabın yettiği ilk bölümde yazar", async () => {
  await open("/app");
  await page.getByText("Claude, Anthropic’in yapay zekâ asistanıdır; ücretsiz hesabı yeter.").waitFor();
});

test("koyu görünümde ve iki kat yazıda yazılar resmin üstüne binmez, yatay kaymaz", async () => {
  // Tarayıcının yazısını iki katına çıkaran kişide genişlik sınırı da iki katına çıkar: yan yana düzen 2048 pikselde başlar.
  await page.setViewportSize({ width: 2048, height: 1100 });
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["/app", "/app/signup", "/app/login"]) {
    await open(path);
    await page.evaluate("document.documentElement.style.fontSize = '200%'");
    expect(await slidesSideways(page), path).toBe(false);
    const title = page.getByRole("heading", { level: 1 });
    const { scrollWidth, clientWidth } = await title.evaluate((element) => {
      const { scrollWidth, clientWidth } = element as unknown as { scrollWidth: number; clientWidth: number };
      return { scrollWidth, clientWidth };
    });
    expect(scrollWidth, path).toBeLessThanOrEqual(clientWidth);
    // Kapalı duran satırın (parolamı unuttum) yeri yoktur; açılmış hâline de bakılır.
    const forgotten = page.getByRole("button", { name: "Parolamı unuttum" });
    if (path === "/app/login") await forgotten.click();
    for (const text of await page.locator(":is(main h1, main h2, main p, main button, main input, main a, main li):visible").all()) {
      const { x, width } = await box(text);
      expect([x >= 1024, x + width <= 2048], `${path}: ${await text.innerText()}`).toEqual([true, true]);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
});

test("1024 pikselin altında resim üstte, yazı altında kalır", async () => {
  for (const width of [360, 390, 1023]) {
    await page.setViewportSize({ width, height: 844 });
    await open("/app/login");
    const [title, picture] = [await box(page.getByRole("heading")), await box(page.locator("main > div").first())];
    expect(title.y, String(width)).toBeGreaterThanOrEqual(picture.y + picture.height);
    expect(picture.y, String(width)).toBe(0);
    // Sayfa ortadadır ve telefondan geniş değildir.
    expect([picture.x + picture.width / 2, picture.width], String(width)).toEqual([width / 2, Math.min(width, 448)]);
    expect(await titleSize(), String(width)).toBe(width === 360 ? "32.4px" : "34px");
  }
});

test("betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
