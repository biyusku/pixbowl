import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { getSummary } from "../../src/server/services/summary.ts";
import { withoutWater } from "../../src/server/services/water-nutrient.ts";
import { decodePng } from "./png.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";
import { clear, drink, eat, goals } from "./week-sample.ts";

// Hafta sayfasının ısı haritası, açılan satırları ve kart altı notları (docs/parca-4c.md, "Hafta sayfası").

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const DAYS = ["14", "15", "16", "17", "18", "19", "20"].map((day) => `2026-12-${day}`);

const card = () => page.locator("#besin-listesi");
const row = (name: string) => card().getByRole("button", { name: new RegExp(`^${name},`) });
const below = () => page.getByRole("region", { name: /Dikkat çekenler|Tüm besinler|Besinler/ });
const cellsOf = (name: string) => row(name).locator("[data-cell]").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-cell")));
const names = () => card().locator("button[aria-describedby]").evaluateAll((rows) => rows.map((element) => element.getAttribute("aria-label")!.split(",")[0]));
const open = async (address = "/app/week") => {
  await page.goto(`${site.appUrl}${address}`);
  await page.locator("#besin-listesi").waitFor();
};
const openAll = async () => {
  await open();
  await card().getByRole("button", { name: /^Tüm besinler/ }).click();
  await page.getByRole("heading", { name: "Tüm besinler" }).waitFor();
};
const sorted = (text: string | null) => text?.replace(/\s+/g, " ").replaceAll(" ,", ",").trim();
const number = (value: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 }).format(value);

/** Altı halin hepsi, kısmen eksik bir gün ve ortalaması aşan, tutan, eksik kalan besinler. */
async function mixedWeek() {
  await goals(claude,
    ["energy", 2000, "around", "2026-12-01"], ["protein", 100, "min", "2026-12-01"], ["fat", 80, "around", "2026-12-01"],
    ["sodium", 2000, "max", "2026-12-01"], ["vitamin_c", 90, "min", "2026-12-01"], ["vitamin_e", 15, "min", "2026-12-01"], ["calcium", 1000, "min", "2026-12-01"]);
  await eat(claude, "2026-12-14", { energy: 2000, protein: 110, fat: 80, sodium: 1500, vitamin_c: 90, vitamin_e: 4, calcium: 410 });
  await eat(claude, "2026-12-15", { energy: 2100, protein: 100, fat: 120, sodium: 3000, vitamin_c: 100, calcium: 550 });
  await drink(claude, "2026-12-15", 1000, 640);
  await eat(claude, "2026-12-17", { energy: 1500, protein: 90, fat: 60, sodium: 1900, vitamin_c: 95, calcium: 180 });
  await eat(claude, "2026-12-18", { energy: 1900, protein: 105, fat: 100, sodium: 2500, vitamin_c: 90, vitamin_e: 9, calcium: 360 });
  await eat(claude, TODAY, { energy: 1600, protein: 95, fat: 95, sodium: 2600, vitamin_c: 92 });
  await eat(claude, TODAY, { energy: 300, protein: 5, fat: 5, sodium: 10, vitamin_c: 0, calcium: 90 }, { confidence: "low" });
}

beforeAll(async () => {
  site = await openSite({ viewport: { width: 390, height: 844 } });
  page = site.page;
  await site.start({ clock: NOW.toISOString() });
  claude = asClaude(site);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

beforeEach(async () => {
  await clear(claude);
  await mixedWeek();
});

test("kapalıyken yalnızca haftalık ortalaması aşan ya da eksik kalanlar, Bugün'deki sırayla; makrolar da girer", async () => {
  await open();
  await page.getByRole("heading", { name: "Dikkat çekenler" }).waitFor();
  const { nutrients } = await getSummary(claude.me, { period: "week", date: TODAY }, NOW);
  const of = (status: string) => nutrients.filter((nutrient) => nutrient.status === status);
  const expected = [
    ...of("over").sort((a, b) => b.target_percent! - a.target_percent!),
    ...of("low").sort((a, b) => a.target_percent! - b.target_percent!),
  ].map(({ name }) => name);
  expect(expected).toEqual(["Yağ", "Sodyum", "E vitamini", "Kalsiyum"]);
  expect(await names()).toEqual(expected);
});

test("her günün hücresi o günün özetindeki durumdur; kayıt yok, verisi yok ve eksik birbirine karışmaz", async () => {
  await openAll();
  expect(await cellsOf("Sodyum")).toEqual(["neutral", "over", "none", "neutral", "over", "over", "none"]);
  expect(await cellsOf("E vitamini")).toEqual(["low", "nodata", "none", "nodata", "neutral", "nodata", "none"]);
  expect(await cellsOf("Yağ")).toEqual(["met", "over", "none", "neutral", "over", "over", "none"]);
  // Bütün besinler, bütün günler: sunucunun günlük özetiyle aynı.
  const days = await Promise.all(DAYS.map((date) => getSummary(claude.me, { date }, NOW)));
  const targeted = (await getSummary(claude.me, { period: "week", date: TODAY }, NOW)).nutrients.filter(({ target }) => target);
  expect(await names()).toEqual(targeted.map(({ name }) => name));
  for (const { key, name } of targeted) {
    const expected = days.map(({ entry_count, nutrients }) => {
      const { total, status } = nutrients.find((nutrient) => nutrient.key === key)!;
      return entry_count === 0 ? "none" : total === null ? "nodata" : status;
    });
    expect(await cellsOf(name), name).toEqual(expected);
  }
});

test("satırın yüzdesi ve durumu haftalık özettekidir; eksik verili ortalamada 'en az' yazar", async () => {
  await openAll();
  const { nutrients, entry_count } = await getSummary(claude.me, { period: "week", date: TODAY }, NOW);
  for (const { name, target, target_percent, status, entries_with_data } of nutrients.filter(({ target }) => target)) {
    const text = sorted(await row(name).textContent())!;
    if (target_percent === null) {
      expect(text, name).toBe(`${name}verisi yok`);
      continue;
    }
    const partial = entries_with_data < entry_count;
    expect(text, name).toBe(`${name}${partial ? "en az " : ""}%${number(target_percent)}`);
    const label = (await row(name).getAttribute("aria-label"))!;
    expect(label, name).toContain(`${target!.type === "max" ? "sınırın" : "hedefin"} ${partial ? "en az " : ""}%${number(target_percent)}`);
    expect(label.endsWith(status === "low" ? ", eksik" : status === "over" ? ", aşıldı" : status === "met" ? ", tamam" : ""), label).toBe(true);
    // Ortalama eksik ya da aşılmışsa yanında işareti durur.
    const marks = await row(name).locator(":scope > span:last-child [data-mark]").evaluateAll((found) => found.map((mark) => mark.getAttribute("data-mark")));
    expect(marks, name).toEqual(status === "low" || status === "over" ? [status] : []);
  }
  expect(await row("E vitamini").textContent()).toContain("en az");
  expect(await row("Yağ").textContent()).not.toContain("en az");
});

test("uzun besin adı haritada kısa yazılır ve tek satırda kalır; ekran okuyucu tamamını okur", async () => {
  await goals(claude, ["omega3_epa_dha", 250, "min", "2026-12-01"], ["carbs", 290, "around", "2026-12-01"]);
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await openAll();
    const omega = row("Omega-3 \\(EPA\\+DHA\\)");
    expect(await omega.locator("span").first().innerText()).toBe("Omega-3");
    expect((await omega.boundingBox())!.height).toBe((await row("Kalsiyum").boundingBox())!.height);
    expect(await row("Karbonhidrat").locator("span").first().innerText()).toBe("Karbonhidrat");
  }
  await page.setViewportSize({ width: 390, height: 844 });
});

test("satır düğmedir: açık olduğunu söyler, günlerin hali açıklamasındadır; açılınca her günün değeri yazar", async () => {
  await open();
  const calcium = row("Kalsiyum");
  expect(await calcium.getAttribute("aria-expanded")).toBe("false");
  const described = await page.locator(`[id="${await calcium.getAttribute("aria-describedby")}"]`).textContent();
  expect(described).toBe("Pazartesi eksik, Salı arada, Perşembe eksik, Cuma eksik, Cumartesi eksik");
  expect((await calcium.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  expect(await calcium.locator("button, a").count()).toBe(0);
  await calcium.click();
  expect(await calcium.getAttribute("aria-expanded")).toBe("true");
  const details = page.locator(`[id="${await calcium.getAttribute("aria-controls")}"]`);
  const lines = () => details.locator("dl > div").evaluateAll((found) => found.map((line) => (line as unknown as { innerText: string }).innerText)).then((found) => found.map(sorted));
  const week = (await getSummary(claude.me, { period: "week", date: TODAY }, NOW)).nutrients.find(({ key }) => key === "calcium")!;
  expect(week.daily_average).toBe(318);
  expect(await lines()).toEqual([
    "Günlük ortalama en az 318 /, hedef 1.000 mg",
    "Pazartesi 410 mg, eksik",
    "Salı 550 mg",
    "Perşembe 180 mg, eksik",
    "Cuma 360 mg, eksik",
    "Cumartesi en az 90 mg, eksik",
  ]);
  await calcium.press("Enter");
  expect(await calcium.getAttribute("aria-expanded")).toBe("false");
  expect(await details.count()).toBe(0);
  // Kaydı olup verisi olmayan gün satırda "verisi yok"tur; kaydı olmayan gün satırda yoktur.
  await row("E vitamini").click();
  const text = sorted(await card().locator("dl").innerText())!;
  expect(text).toContain("Salı verisi yok");
  expect(text).not.toContain("Çarşamba");
  expect(text).not.toMatch(/(^| )0 /);
});

test("açılmış listenin sonunda hedefi olmayanlar günlük ortalamalarıyla, durumsuz durur", async () => {
  await openAll();
  const section = page.getByRole("region", { name: "Hedefi olmayanlar" });
  const items = await section.getByRole("listitem").allTextContents();
  expect(items.map(sorted)).toContain("Su1.640 ml");
  expect(items.map(sorted)).toContain("Doymuş yağverisi yok");
  expect(await section.locator("[data-cell], [data-mark], button").count()).toBe(0);
  const untargeted = (await getSummary(claude.me, { period: "week", date: TODAY }, NOW)).nutrients.filter(({ target }) => !target);
  expect(items).toHaveLength(untargeted.length);
  await card().getByRole("button", { name: "Daha az göster" }).click();
  expect(await page.evaluate("document.activeElement.textContent")).toBe("Dikkat çekenler");
});

test("kart altı: kaç günün ortalaması olduğu, bugün, tahmin payı ve ≥; yalnızca gerektiğinde", async () => {
  await open();
  const { logged_days, low_confidence_energy } = await getSummary(claude.me, { period: "week", date: TODAY }, NOW);
  expect([logged_days, low_confidence_energy.percent]).toEqual([5, 3]);
  const notes = () => below().locator("p").allInnerTexts();
  expect((await notes()).map(sorted)).toEqual([
    "Bugün dahil 5 günün ortalaması; kalorinin %3’ü tahmin.",
    '"En az" işaretli değerin bazı kayıtlarda verisi yok, gerçeği daha yüksek olabilir.',
  ]);
  // Bugünün kaydı yokken "Bugün dahil" demez; başka hafta da demez.
  await clear(claude);
  await goals(claude, ["energy", 2000, "around", "2026-12-01"]);
  await eat(claude, "2026-12-18", { energy: 900 });
  await eat(claude, "2026-12-08", { energy: 900 });
  for (const address of ["/app/week", "/app/week?day=2026-12-08"]) {
    await open(address);
    expect((await notes()).map(sorted)).toEqual(["1 günün ortalaması."]);
  }
});

test("lejant altı hali adıyla yazar ve haritanın altındadır; gün başlığı kaydırınca üstte kalır", async () => {
  await openAll();
  const legend = page.getByRole("list", { name: "Hücrelerin anlamı" });
  expect(await legend.getByRole("listitem").allTextContents()).toEqual(["tamam", "arada", "eksik", "aşıldı", "verisi yok", "kayıt yok"]);
  expect((await legend.boundingBox())!.y).toBeGreaterThan((await card().boundingBox())!.y + (await card().boundingBox())!.height);
  await page.setViewportSize({ width: 390, height: 500 });
  await row("Kalsiyum").evaluate((element) => element.scrollIntoView({ block: "center" }));
  const header = page.locator("[data-day-header]");
  expect(await header.innerText()).toMatch(/^Pt\s+Sa\s+Ça\s+Pe\s+Cu\s+Ct\s+Pz\s+Ort\.$/);
  expect(Math.round((await header.boundingBox())!.y)).toBe(0);
  // Gün adı, hücresinin üstündedir.
  const centers = (selector: string, root: ReturnType<typeof row>) =>
    root.locator(selector).evaluateAll((found) => found.map((element) => Math.round(element.getBoundingClientRect().left + element.getBoundingClientRect().width / 2)));
  expect((await centers(":scope > span", header)).slice(1, 8)).toEqual(await centers("[data-cell]", row("Kalsiyum")));
  await page.setViewportSize({ width: 390, height: 844 });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`altı hal renksiz de ayrılır: ${colorScheme === "light" ? "açık" : "koyu"} tema`, async () => {
    await page.emulateMedia({ colorScheme });
    await open();
    // Hücreler tam piksele oturtulur: kesirli yerde duran iki aynı hücre de farklı görünür, ayrım boşuna geçerdi.
    await page.evaluate(`(() => {
      const board = document.createElement("div");
      board.id = "board";
      Object.assign(board.style, { position: "fixed", inset: "0 0 auto 0", height: "40px", zIndex: "99", background: "var(--card)" });
      document.querySelectorAll("[aria-label='Hücrelerin anlamı'] [data-cell]").forEach((cell, index) => {
        const copy = board.appendChild(cell.cloneNode(true));
        Object.assign(copy.style, { position: "absolute", top: "10px", left: 10 + index * 40 + "px" });
      });
      document.body.append(board);
    })()`);
    const cells = page.locator("#board [data-cell]");
    // Renkler tümüyle griye çevrilir ve dolguların tonu eşitlenir: geriye yalnızca biçim kalır.
    const shapes: { state: string; levels: number[] }[] = [];
    for (const cell of await cells.all()) {
      const { width, height, channels, data } = decodePng(await cell.screenshot({ animations: "disabled" }));
      const levels: number[] = [];
      for (let i = 0; i < width * height; i++) levels.push(0.299 * data[i * channels]! + 0.587 * data[i * channels + 1]! + 0.114 * data[i * channels + 2]!);
      shapes.push({ state: (await cell.getAttribute("data-cell"))!, levels });
    }
    expect(shapes).toHaveLength(6);
    expect(new Set(shapes.map(({ levels }) => levels.length)).size).toBe(1);
    for (const [index, a] of shapes.entries()) {
      for (const b of shapes.slice(index + 1)) {
        const differing = a.levels.filter((level, pixel) => Math.abs(level - b.levels[pixel]!) > 25).length / a.levels.length;
        expect(differing, `${a.state} / ${b.state}`).toBeGreaterThan(0.08);
      }
    }
    // Eksik ile aşıldının dolgusu gride birbirine yakındır; onları üçgenin yönü ayırır.
    const markOf = (state: string) => cells.and(page.locator(`[data-cell=${state}]`)).locator("path").getAttribute("d");
    expect(await markOf("low")).not.toBe(await markOf("over"));
    await page.emulateMedia({ colorScheme: "light" });
  });
}

test("hafta içinde hedef değişen besinin açılan satırı bunu ve her günün kendi hedefini yazar; değişmeyende yazmaz", async () => {
  await goals(claude, ["sodium", 2700, "max", "2026-12-18"], ["fat", null, "around", "2026-12-19"]);
  await openAll();
  expect(await cellsOf("Sodyum")).toEqual(["neutral", "over", "none", "neutral", "neutral", "neutral", "none"]);
  await row("Sodyum").click();
  const details = card().locator("dl").first();
  const text = sorted(await details.locator("xpath=..").innerText())!;
  expect(text).toContain("Hedef hafta içinde değişti: her gün kendi hedefine, ortalama son hedefe göre.");
  expect(text).toMatch(/Salı 3\.000 \/, sınır 2\.000 mg, aşıldı/);
  expect(text).toMatch(/Cuma 2\.500 \/, sınır 2\.700 mg/);
  await row("Kalsiyum").click();
  expect(await card().getByText(/^Hedef hafta içinde değişti/).count()).toBe(1);
  // Hedefi hafta içinde kaldırılan besin hedefi olmayanlardadır ve nedenini söyler.
  const fat = page.getByRole("region", { name: "Hedefi olmayanlar" }).getByRole("listitem").filter({ hasText: "Yağ" }).first();
  expect(await fat.textContent()).toContain("Hedefi hafta içinde kaldırıldı.");
});

test("dikkat isteyen besin yokken üç hal ayrılır: hepsinin, bir kısmının, hiçbirinin verisi var", async () => {
  const sentence = () => card().locator("p").innerText();
  const set = async (nutrients: Record<string, number>) => {
    await clear(claude);
    await goals(claude, ["energy", 2000, "around", "2026-12-01"], ["iron", 10, "min", "2026-12-01"]);
    await eat(claude, "2026-12-18", nutrients);
  };
  await set({ energy: 2000, iron: 10 });
  await open();
  expect(await sentence()).toBe("Eksik ya da aşılan besin yok.");
  expect(await page.locator("[data-day-header], [data-cell]").count()).toBe(0);
  await set({ energy: 2000 });
  await open();
  expect(await sentence()).toBe("Verisi olan besinlerde eksik ya da aşılan yok.");
  expect(sorted(await card().getByRole("button").textContent())).toBe("Tüm besinler1 besinin verisi yok");
  await set({ protein: 5 });
  await open();
  expect(await sentence()).toBe("Hedefi olan besinlerin verisi yok.");
});

test("hedefi hiç olmayan hafta ortalamaları gösterir, hücre ve lejant göstermez; boş haftada liste yoktur", async () => {
  await clear(claude);
  await eat(claude, "2026-12-18", { energy: 2000 });
  await open();
  await page.getByRole("heading", { name: "Besinler" }).waitFor();
  await card().getByRole("button").click();
  expect(await page.locator("[data-cell], [data-day-header]").count()).toBe(0);
  expect(sorted(await page.getByRole("region", { name: "Hedefi olmayanlar" }).getByRole("listitem").first().textContent())).toBe("Kalori2.000 kcal");
  await page.goto(`${site.appUrl}/app/week?day=2026-12-01`);
  await page.getByText("Bu haftada kayıt yok.").waitFor();
  expect(await card().count()).toBe(0);
});

test("suyun hücresi ve ortalaması su yazılan günlerindir, yemek yazılanların değil", async () => {
  await goals(claude, ["water", 2000, "min", "2026-12-01"]);
  await drink(claude, "2026-12-16", 2100);
  const notes = () => below().locator("p").allInnerTexts();
  // Satırı kapalı listede yokken suyun notu da yoktur.
  await open();
  expect(sorted((await notes())[0]!)).toBe("Bugün dahil 5 günün ortalaması; kalorinin %3’ü tahmin.");
  await openAll();
  // 15'inde yemek de su da var, 16'sında yalnızca su; öteki günlerde su yazılmamış, "verisi yok" değil "kayıt yok".
  expect(await cellsOf("Su")).toEqual(["none", "neutral", "met", "none", "none", "none", "none"]);
  expect(await cellsOf("Kalori")).toEqual(["met", "met", "none", "neutral", "met", "met", "none"]);
  expect(sorted(await row("Su").getAttribute("aria-label"))).toBe("Su, haftalık ortalama hedefin %94’ü");
  expect(sorted((await notes())[0]!)).toBe("Bugün dahil 5 günün ortalaması; kalorinin %3’ü tahmin. Su, yazıldığı 2 günün ortalaması.");
  await row("Su").click();
  const lines = await card().locator("[id$=-gunler] > dl > div").allInnerTexts();
  expect(lines.map(sorted)).toEqual(["Günlük ortalama 1.870 /, hedef 2.000 ml", "Salı 1.640 ml", "Çarşamba 2.100 ml, tamam"]);

  // Su yemekle aynı günlerde yazıldıysa ayrıca söylenecek bir şey yoktur.
  await clear(claude);
  await goals(claude, ["water", 2000, "min", "2026-12-01"]);
  await eat(claude, "2026-12-15", { energy: 900 });
  await drink(claude, "2026-12-15", 500);
  await openAll();
  expect(sorted((await notes())[0]!)).toBe("1 günün ortalaması.");
});

test("yalnızca su yazılmış haftada suyun satırı görünür; hiçbir yerde 0 gün ya da 0 kalori yazmaz", async () => {
  await clear(claude);
  await goals(claude, ["energy", 2000, "around", "2026-12-01"], ["water", 2000, "min", "2026-12-01"]);
  await drink(claude, "2026-12-18", 500);
  await drink(claude, TODAY, 750);
  await open();
  await page.getByText("Bu haftada yemek kaydı yok.").waitFor();
  expect(await names()).toEqual(["Su"]);
  expect(await cellsOf("Su")).toEqual(["none", "none", "none", "none", "low", "low", "none"]);
  expect((await below().locator("p").allInnerTexts()).map(sorted)).toEqual(["Bugün dahil 2 günün ortalaması."]);
  expect(await page.locator("main").innerText()).not.toMatch(/\b0\b/);
});

test("360 px'te 24 besin, yedi gün ve ortalama sığar; dört haneli yüzde ve en uzun ad taşmaz", async () => {
  await page.setViewportSize({ width: 360, height: 780 });
  const all = (await getSummary(claude.me, { date: TODAY }, NOW)).nutrients;
  await goals(claude, ...all.map(({ key }) => [key, 1, "max", "2026-12-01"] as [string, number, "max", string]));
  await eat(claude, "2026-12-18", Object.fromEntries(withoutWater(all).map(({ key }) => [key, 12345])));
  await drink(claude, "2026-12-18", 5000, 5000, 2345);
  await openAll();
  expect(await names()).toHaveLength(24);
  expect(await page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth")).toBe(true);
  // Yazı sütunundan taşmaz, hücrenin üstüne binmez.
  const spilled = await card().locator("button[aria-describedby]").evaluateAll((rows) =>
    rows.flatMap((element) => {
      const parts = [...element.children].map((part) => part.getBoundingClientRect());
      const inner = element.lastElementChild!.firstElementChild!;
      const spills = inner.scrollWidth > element.lastElementChild!.clientWidth + 1 || element.firstElementChild!.scrollWidth > element.firstElementChild!.clientWidth + 1;
      const overlaps = parts.slice(1).some((part, index) => part.left < parts[index]!.right - 0.5);
      return spills || overlaps || element.scrollHeight > element.clientHeight + 1 ? [element.getAttribute("aria-label")] : [];
    }),
  );
  expect(spilled).toEqual([]);
  expect(await row("Kalori").textContent()).toMatch(/%\d{1,3}\.\d{3}/);
  await page.setViewportSize({ width: 390, height: 844 });
});

test("ısı haritasında betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
