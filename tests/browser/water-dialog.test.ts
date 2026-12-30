import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { getHistory } from "../../src/server/services/history.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";
import { TODAY, waterOn } from "./water-card.ts";
import { clear, drink, goals } from "./week-sample.ts";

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

test("düğmenin miktarı siteden son eklenendir: 500 ekleyince 500, silinince öncekine döner; Claude'un suyu değiştirmez", async () => {
  await ui.open();
  await ui.opener().click();
  const box = ui.dialog().getByRole("textbox", { name: "Miktar", exact: true });
  expect(await box.inputValue()).toBe("250");
  expect(await ui.dialog().getByRole("radio", { name: "250 ml" }).isChecked()).toBe(true);
  await ui.dialog().locator("label", { hasText: "500" }).click();
  expect(await box.inputValue()).toBe("500");
  await ui.dialog().getByRole("button", { name: "Ekle", exact: true }).click();
  await ui.notice().getByText("Su eklendi: 500 ml", { exact: true }).waitFor();
  expect(await ui.dialog().count()).toBe(0);
  expect(await ui.quick().innerText()).toBe("500 ml");

  await drink(claude, TODAY, 200);
  await page.reload();
  await ui.card().getByText("0,7", { exact: true }).waitFor();
  expect(await ui.quick().innerText()).toBe("500 ml");

  await ui.opener().click();
  // Saati bilinmeyen su sonda durur ve bunu söyler.
  const rows = ui.dialog().getByRole("list", { name: "Günün suyu" }).getByRole("listitem");
  expect(await rows.allInnerTexts()).toEqual([expect.stringMatching(/^15:0\d\s*500 ml$/), expect.stringMatching(/^saatsiz\s*200 ml$/)]);
  await ui.dialog().getByRole("button", { name: /^Sil: 15:0\d, 500 ml$/ }).click();
  await ui.notice().getByText("Su silindi: 500 ml", { exact: true }).waitFor();
  expect(await ui.quick().innerText()).toBe("250 ml");
  expect(await ui.opener().innerText()).toMatch(/^0,2\s/);

  await ui.notice().getByRole("button", { name: "Geri al" }).click();
  await ui.notice().getByText("Geri alındı: 500 ml su", { exact: true }).waitFor();
  expect(await ui.quick().innerText()).toBe("500 ml");
  expect((await getHistory(claude.me, {})).changes.map(({ actor, action }) => `${actor} ${action}`)).toEqual(["manual restore", "manual delete", "claude create", "manual create"]);
});

test("yanlış miktar kutusunun altında söylenir, pencere açık kalır; 1.250 bin iki yüz ellidir", async () => {
  await ui.open();
  await ui.opener().click();
  const box = ui.dialog().getByRole("textbox", { name: "Miktar", exact: true });
  const add = ui.dialog().getByRole("button", { name: "Ekle", exact: true });
  await box.fill("");
  await add.click();
  await ui.dialog().getByText("Boş bırakılamaz.", { exact: true }).waitFor();
  await box.fill("0,25");
  expect(await ui.dialog().getByRole("radio", { checked: true }).count()).toBe(0);
  await add.click();
  await ui.dialog().getByText("1 ile 5.000 arasında bir tam sayı yaz.", { exact: true }).waitFor();
  expect(await box.getAttribute("aria-invalid")).toBe("true");
  await box.fill("1.250");
  await box.press("Enter");
  await ui.notice().getByText("Su eklendi: 1.250 ml", { exact: true }).waitFor();
  expect(await ui.drinks()).toMatchObject([{ amount_ml: 1250 }]);
});

test("hedef satırı bugünün hedefini açar; kaydedince kart yenilenir", async () => {
  await goals(claude, ["water", 1500, "min", "2026-12-01"], ["water", 3000, "max", "2026-12-15"]);
  await drink(claude, "2026-12-10", 1000);
  await ui.open("/app?day=2026-12-10");
  await ui.says("1,5 litre hedefin %67’si");
  await ui.opener().click();
  await ui.dialog().getByRole("button", { name: "Hedef günde 1,5 litre" }).click();
  // Eski günün hedefi 1.500'dür; düzenlenen, bugün geçerli olandır.
  const box = ui.dialog().getByRole("textbox", { name: "Günde kaç ml" });
  await box.waitFor();
  expect(await box.inputValue()).toBe("3000");
  await box.fill("2500");
  await ui.dialog().getByRole("button", { name: "Kaydet" }).click();
  await ui.notice().getByText(/^Su: .*2\.500 ml/).waitFor();

  await ui.open();
  await ui.says("günlük sınır 2,5 litre");
  await ui.opener().click();
  await ui.dialog().getByRole("button", { name: "Hedef günde en çok 2,5 litre" }).waitFor();
});

test("hedefi olmayan su 'Hedef koy' der, içilmişse bardak yarımdır", async () => {
  await drink(claude, TODAY, 1250);
  await ui.open();
  await ui.says("Hedef koy");
  expect(await ui.filled()).toBe("7");
  await ui.opener().click();
  await ui.dialog().getByRole("button", { name: "Hedef Hedef koy" }).click();
  expect(await ui.dialog().getByRole("textbox", { name: "Günde kaç ml" }).inputValue()).toBe("");
});

test("su penceresinde betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
