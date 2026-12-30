import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { addSampleDay } from "../../scripts/sample-data.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { withoutWater } from "../../src/server/services/water-nutrient.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

// Besinler tek yerde (docs/parca-4c.md, "Dikkat çekenler ve bütün besinler tek yerdedir"; ölçüt 29, 30, 33).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const DAY = "2026-12-19";
const at = (day: string, nutrients: Record<string, number>, name = "Deneme") =>
  ({ eaten_at: `${day}T12:00:00+03:00`, meal: "lunch", name, source: "label", confidence: "high", nutrients }) as never;

const list = (name: string) => page.getByRole("region", { name, exact: true });
const opener = () => page.getByRole("button", { name: /^Tüm besinler/ });
const closer = () => page.getByRole("button", { name: "Daha az göster" });
const open = async (day: string) => {
  await page.goto(`${site.appUrl}/app?day=${day}`);
  await opener().waitFor();
};
const rows = async (name: string) => list(name).getByRole("listitem").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));

/** Beklenen liste sunucunun özetinden kurulur: makrolar dışında önce en çok aşan, sonra en eksik. */
async function expected(day: string) {
  const rest = (await getSummary(claude.me, { date: day })).nutrients.filter(({ group }) => group !== "macro");
  const of = (status: string) => rest.filter((nutrient) => nutrient.status === status);
  const percent = ({ target_percent }: { target_percent: number | null }) => target_percent!;
  return [...of("over").sort((a, b) => percent(b) - percent(a)), ...of("low").sort((a, b) => percent(a) - percent(b))];
}

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  claude = asClaude(site);
  await addSampleDay(claude, DAY);
  // İki sınır birden aşılmış: sodyum %200, kafein %150.
  await claude.addEntries(at("2026-12-18", { energy: 500, sodium: 4600, caffeine: 600, zinc: 1, calcium: 100, iron: 1, folate: 40, vitamin_c: 4 }));
  // Bütün hedefler tutuyor: dikkat isteyen besin yok, verisi bilinmeyen de yok.
  const targets = (await getSummary(claude.me, { date: "2026-12-17" })).nutrients.filter(({ target }) => target);
  await claude.addEntries(at("2026-12-17", Object.fromEntries(targets.map(({ key, target }) => [key, target!.type === "max" ? target!.amount / 2 : target!.amount]))));
  // Yalnızca ikisinin verisi var, ikisi de tutuyor.
  await claude.addEntries(at("2026-12-15", { energy: 500, zinc: 12, vitamin_c: 100 }));
  // Hedefli besinlerin hiçbirinin verisi yok.
  await claude.addEntries(at("2026-12-16", { energy: 500 }));
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

test("kapalı liste en çok dört besin gösterir: önce en çok aşan, sonra en eksik; gerisini satır söyler", async () => {
  for (const day of [DAY, "2026-12-18"]) {
    await open(day);
    const all = await expected(day);
    expect(all.length).toBeGreaterThan(4);
    expect(await rows("Dikkat çekenler"), day).toEqual(all.slice(0, 4).map(({ name }) => name));
    const hidden = all.slice(4);
    expect(hidden.every(({ status }) => status === "low")).toBe(true);
    expect(await opener().innerText(), day).toMatch(new RegExp(`${hidden.length} eksik daha`));
  }
  // İki aşılan başta, yüzdesi büyük olan önce; durumunu ekran okuyucu yazıyla duyar.
  expect((await rows("Dikkat çekenler")).slice(0, 2)).toEqual(["Sodyum", "Kafein"]);
  const [first, , third] = await list("Dikkat çekenler").getByRole("listitem").allTextContents();
  expect(first).toMatch(/Sodyum aşıldı.*%200/);
  expect(third).toContain("eksik");
});

test("Tüm besinler aynı yerde açılır, açık olduğunu söyler; başlık da değişir", async () => {
  await open(DAY);
  expect(await opener().getAttribute("aria-expanded")).toBe("false");
  const before = (await list("Dikkat çekenler").boundingBox())!.y;
  await opener().focus();
  await page.keyboard.press("Enter");
  const all = list("Tüm besinler");
  await all.waitFor();
  expect((await all.boundingBox())!.y).toBeCloseTo(before, 0);
  expect(await list("Dikkat çekenler").count()).toBe(0);
  expect(await closer().getAttribute("aria-expanded")).toBe("true");
  // Su kendi kartındadır, listede bir daha yazılmaz.
  const nutrients = withoutWater((await getSummary(claude.me, { date: DAY })).nutrients);
  expect(await rows("Tüm besinler")).toEqual(
    // Gruplar sabit sıradadır, grubun içi sunucunun sırasıdır.
    ["macro", "vitamin", "mineral", "brain", "other"].flatMap((group) =>
      nutrients.filter((nutrient) => nutrient.group === group).map(({ name }) => name),
    ),
  );
  expect(await all.getByRole("heading", { level: 3 }).allTextContents()).toEqual(["Kalori ve makrolar", "Vitamin", "Mineral", "Beyin", "Diğer"]);
  // Basılan satır yerinden kalktı; odak sayfanın başına düşmez, listenin başlığındadır.
  expect(await page.evaluate("document.activeElement?.textContent")).toBe("Tüm besinler");
});

test("Daha az göster listeyi kapatır; ekran ve odak başlığa döner", async () => {
  // Kısa ekranda ve düğme ekranın üst kenarındayken: tarayıcının kendi kaydırması başlığı göstermeye yetmez.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: 480 });
  await open(DAY);
  await opener().click();
  await closer().evaluate((element) => element.scrollIntoView());
  expect(await page.evaluate<number>("scrollY")).toBeGreaterThan(400);
  await closer().click();
  await list("Dikkat çekenler").waitFor();
  expect(await page.evaluate("document.activeElement?.textContent")).toBe("Dikkat çekenler");
  const heading = (await page.getByRole("heading", { name: "Dikkat çekenler" }).boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(0);
  expect(heading.y).toBeLessThan(400);
  // Klavyeyle bir sonraki durak yine açan satırdır.
  await page.keyboard.press("Tab");
  expect(await page.evaluate("document.activeElement?.getAttribute('aria-expanded')")).toBe("false");
  await page.setViewportSize(size);
});

test("hepsinin verisi varken dikkat isteyen besin yoksa tek cümle söyler, Tüm besinler kalır", async () => {
  await open("2026-12-17");
  const text = await list("Dikkat çekenler").innerText();
  expect(text).toContain("Kalori ve makrolar dışında eksik ya da aşılan besin yok.");
  expect(text).not.toMatch(/daha|verisi yok/);
  // Günün kayıtları kesin: tahmin payı da yazmaz.
  expect(await page.getByText(/^Kalorinin/).count()).toBe(0);
  expect(await list("Dikkat çekenler").getByRole("listitem").count()).toBe(0);
  await opener().click();
  expect(await rows("Tüm besinler")).toHaveLength(23);
  // Eksik veri yok: işaretin anlamı da yazmaz.
  expect(await page.getByText(/işaretli değerin/).count()).toBe(0);
  expect(await page.locator("[data-at-least]").count()).toBe(0);
});

test("bir kısmının verisi yoksa cümle yalnızca verisi olanlar için konuşur, satır kaçının verisi olmadığını yazar", async () => {
  await open("2026-12-15");
  const targeted = (await getSummary(claude.me, { date: "2026-12-15" })).nutrients.filter(({ group, target }) => group !== "macro" && target);
  const unknown = targeted.filter(({ total }) => total === null).length;
  expect(targeted.length - unknown).toBe(2);
  const text = await list("Dikkat çekenler").innerText();
  expect(text).toContain("Kalori ve makrolar dışında, verisi olan besinlerde eksik ya da aşılan yok.");
  expect(text).not.toContain("aşılan besin yok");
  expect(await opener().innerText()).toContain(`${unknown} besinin verisi yok`);
});

test("hiçbirinin verisi yoksa 'eksik yok' demez, verinin olmadığını bir kez söyler", async () => {
  await open("2026-12-16");
  const text = await list("Dikkat çekenler").innerText();
  expect(text).toContain("Kalori ve makrolar dışındaki besinlerin verisi yok.");
  expect(text).not.toMatch(/eksik|aşılan/);
  expect(text.match(/verisi yok/g)).toHaveLength(1);
});

test("en az işaretinin anlamı yalnızca işaret görünürken, bir kez yazar", async () => {
  await open(DAY);
  expect(await page.locator("[data-at-least]").count()).toBeGreaterThan(1);
  expect(await page.getByText(/işaretli değerin bazı kayıtlarda verisi yok/).count()).toBe(1);
});

test("besin listesinde betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
