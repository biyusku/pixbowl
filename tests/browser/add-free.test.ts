import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { listEntries } from "../../src/server/services/entries.ts";
import { entriesById } from "../services/helpers.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const dialog = () => page.getByRole("dialog");
const field = (label: string) => dialog().getByLabel(label, { exact: true });
const save = () => dialog().getByRole("button", { name: "Kaydet" }).click();
const entry = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name, exact: true });
const nutrient = (name: string) =>
  page.getByRole("region", { name: "Tüm besinler" }).getByRole("listitem", { name, exact: true });
const saved = async () => (await listEntries(claude.me)).entries;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site.databaseUrl);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

async function openFree(query = "") {
  await page.getByRole("button", { name: "Ekle", exact: true }).click();
  await page.keyboard.type(query);
  await page.getByRole("dialog").getByText("Serbest kayıt", { exact: true }).click();
}

test("yalnızca doldurulan besin yazılır; boş bırakılan veri yok görünür, sıfır değil", async () => {
  await openFree("Mercimek çorbası");
  expect(await field("Ad").inputValue()).toBe("Mercimek çorbası");
  // Bilinen sıfır ile bilinmeyenin farkı formda da söylenir.
  expect(await dialog().innerText()).toContain("olmadığını bildiğine 0 yaz");
  await page.keyboard.type("180,5");
  await field("Protein").fill("9");
  await field("Yağ").fill("0");
  expect(await field("Demir").isVisible()).toBe(false);
  await dialog().getByText("Öteki besinler").click();
  await field("Demir").fill("3.2");
  await field("Miktar").fill("1 kâse");
  await save();

  await entry("Mercimek çorbası").waitFor();
  expect(await entry("Mercimek çorbası").textContent()).toMatch(/^Mercimek çorbası 1 kâse, tahmin181 kcal$/);
  expect(await saved()).toMatchObject([{ source: "general_estimate", confidence: "low", created_by: "manual" }]);
  // Saklanan değer yazıldığı gibidir; yanıt ve sayfa onu kalorinin ondalığıyla (0) gösterir.
  expect((await entriesById(claude.me, (await saved()).map(({ id }) => id)))[0]?.nutrients).toEqual({ energy: 180.5, protein: 9, fat: 0, iron: 3.2 });
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  expect(await nutrient("Yağ").innerText()).toMatch(/^Yağ\s+0( \/ [\d.]+)? g/);
  expect(await nutrient("Karbonhidrat").innerText()).toContain("verisi yok");
  expect(await nutrient("Demir").innerText()).toContain("3,2 mg");
});

test("etiketten girilen değer tahmin sayılmaz", async () => {
  await openFree();
  await page.keyboard.type("Ayran");
  await field("Kalori").fill("70");
  // İkili seçim radyo düğmeleridir: ok tuşuyla seçilir, ekran okuyucu hangisinin seçili olduğunu söyler.
  const origin = dialog().getByRole("group", { name: "Değerler nereden?" });
  expect(await origin.getByRole("radio", { name: "Tahmin" }).isChecked()).toBe(true);
  await origin.getByRole("radio", { name: "Tahmin" }).focus();
  await page.keyboard.press("ArrowRight");
  expect(await origin.getByRole("radio", { name: "Etiketten" }).isChecked()).toBe(true);
  await save();
  await entry("Ayran").waitFor();
  expect(await entry("Ayran").textContent()).not.toContain("tahmin");
  expect((await saved()).at(-1)).toMatchObject({ source: "label", confidence: "high", quantity_text: null });
});

test("reddedilen serbest kayıtta her hata kendi kutusunda, yazılanlar yerindedir", async () => {
  await openFree();
  await save();
  await dialog().getByText("Boş bırakılamaz.", { exact: true }).waitFor();
  expect(await field("Ad").getAttribute("aria-invalid")).toBe("true");

  await field("Ad").fill("Börek");
  await save();
  // Besinlerin hepsi boşsa hatanın tek bir kutusu yoktur, formun başında görünür.
  await dialog().getByRole("alert").getByText("En az bir besinin değerini yaz", { exact: false }).waitFor();

  await field("Kalori").fill("üç yüz");
  await dialog().getByText("Öteki besinler").click();
  await field("Sodyum").fill("-5");
  await dialog().getByText("Öteki besinler").click();
  await save();
  await dialog().getByText("Sıfır ya da daha büyük bir sayı yaz; bilmiyorsan boş bırak.").first().waitFor();
  expect(await dialog().innerText()).not.toMatch(/energy|sodium|gelen|null/);
  expect(await field("Sodyum").isVisible()).toBe(true);
  expect(await field("Sodyum").getAttribute("aria-invalid")).toBe("true");
  expect(await field("Protein").getAttribute("aria-invalid")).toBe("false");
  expect(await field("Ad").inputValue()).toBe("Börek");
  expect(await field("Kalori").inputValue()).toBe("üç yüz");
  expect(await saved()).toHaveLength(2);

  await field("Kalori").fill("300");
  await field("Sodyum").fill("");
  await save();
  await entry("Börek").waitFor();
  expect((await saved()).at(-1)?.nutrients).toEqual({ energy: 300 });
});

test("besin kutusundaki 1.250 sorulur, sunucuya gitmez", async () => {
  await openFree();
  await page.keyboard.type("Pilav");
  await field("Kalori").fill("1.250");
  const before = (await saved()).length;
  await save();
  await dialog().getByText(/1\.250 iki türlü okunabilir: 1250 ya da 1,25/).waitFor();
  expect(await field("Kalori").getAttribute("aria-invalid")).toBe("true");
  expect(await saved()).toHaveLength(before);
  await field("Kalori").fill("1250");
  await save();
  await entry("Pilav").waitFor();
});

test("serbest kayıtta betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
