/**
 * Örnek veriyle doldurulmuş sayfanın telefon boyutundaki görüntülerini docs/ekran altına yazar:
 * `pnpm shots`. Saat, veri ve pencere sabittir; tasarım değişmediyse dosyalar da değişmez.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTargets } from "../src/server/services/targets.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { openSite } from "../tests/browser/site.ts";

const FOLDER = fileURLToPath(new URL("../docs/ekran", import.meta.url));
const PHONE = { width: 390, height: 844 };

// Bağlantı noktası Hesap sayfasında görünür; her çalıştırmada aynı kalsın.
const PORT = 3210;

const site = await openSite({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce" }, PORT);
const { page } = site;

/** `whole`: pencere sayfa boyu kadar uzar, alt çubuk en altta kalır. */
async function shot(name: string, { whole = false, dark = false } = {}) {
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  if (whole) {
    const height = Number(await page.evaluate("document.documentElement.scrollHeight"));
    await page.setViewportSize({ ...PHONE, height });
  }
  await page.evaluate("document.fonts.ready");
  await page.screenshot({ path: join(FOLDER, `${name}.png`), animations: "disabled", caret: "hide" });
  if (whole) await page.setViewportSize(PHONE);
  await page.emulateMedia({ colorScheme: "light" });
}

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const inDialog = (name: string | RegExp) => page.getByRole("dialog").getByRole("button", { name });
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};

try {
  mkdirSync(FOLDER, { recursive: true });
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  const claude = asClaude(site.databasePath);

  claude.addFoods(
    {
      name: "Kabak çekirdeği",
      edible_ratio: 0.7,
      default_portion_g: 80,
      source: "database",
      nutrients_per_100g: { energy: 574, protein: 30, fat: 49, carbs: 15, fiber: 6.5, magnesium: 550, iron: 8, zinc: 7.6, potassium: 788, sodium: 18 },
    },
    { name: "Yoğurt", brand: "Sütaş", default_portion_g: 200, source: "label", nutrients_per_100g: { energy: 60, protein: 3.5, fat: 3, carbs: 4.7, calcium: 120 } },
    { name: "Tam buğday ekmeği", default_portion_g: 50, source: "label", nutrients_per_100g: { energy: 247, protein: 13, fat: 3.4, carbs: 41, fiber: 7, sodium: 450 } },
    { name: "Muz", default_portion_g: 120, source: "database", nutrients_per_100g: { energy: 89, protein: 1.1, carbs: 22.8, fiber: 2.6, potassium: 358, vitamin_c: 8.7, vitamin_b6: 0.37 } },
  );
  const add = (entry: object) =>
    claude.addEntries({ source: "database", confidence: "medium", ...entry } as Parameters<typeof claude.addEntries>[0]);

  // Dolu gün: 19 Aralık.
  add({
    eaten_at: "2026-12-19T08:40:00+03:00", meal: "breakfast", name: "Menemen, 2 yumurta", quantity_text: "1 tabak",
    nutrients: { energy: 310, protein: 16, fat: 23, carbs: 9, fiber: 2.5, vitamin_c: 60, vitamin_a: 420, vitamin_d: 2.2, vitamin_b12: 1.1, folate: 95, calcium: 90, iron: 2.6, potassium: 560, sodium: 640, choline: 300, vitamin_b6: 0.4 },
  });
  add({ eaten_at: "2026-12-19T08:40:00+03:00", meal: "breakfast", food_id: 3, grams: 100, source: "label", confidence: "high" });
  add({
    eaten_at: "2026-12-19T13:15:00+03:00", meal: "lunch", name: "Soslu makarna", quantity_text: "1 paket", source: "label", confidence: "high",
    nutrients: { energy: 620, protein: 13.5, fat: 26, carbs: 82, sodium: 1450 },
  });
  add({ eaten_at: "2026-12-19T16:00:00+03:00", meal: "snack", food_id: 1, grams: 80, grams_basis: "with_shell", source: "weighed", confidence: "high" });
  add({ eaten_at: "2026-12-19T16:20:00+03:00", meal: "snack", name: "Filtre kahve, 2 fincan", nutrients: { energy: 4, caffeine: 190, water: 480 } });
  add({
    eaten_at: "2026-12-19T19:30:00+03:00", meal: "dinner", name: "Izgara somon ve salata", source: "photo_estimate", confidence: "low",
    nutrients: { energy: 480, protein: 38, fat: 31, carbs: 8, omega3_epa_dha: 1900, vitamin_d: 13.4, vitamin_b12: 4.8, potassium: 900 },
  });
  add({ eaten_at: "2026-12-19", meal: "supplement", name: "Magnezyum sitrat", quantity_text: "1 tablet", source: "label", confidence: "high", nutrients: { magnesium: 100 } });

  await open("/");
  await page.getByRole("region", { name: "Kayıtlar" }).waitFor();
  await shot("01-dolu-gun-acik");
  await shot("02-dolu-gun-koyu", { dark: true });
  await shot("03-dolu-gun-tamami-acik", { whole: true });
  await shot("04-dolu-gun-tamami-koyu", { whole: true, dark: true });

  await open("/?gun=2026-12-20");
  await shot("05-bos-gun");

  // Ekleme, üç dokunuş: yiyecek, gerekirse öğün, kaydet.
  await open("/");
  await button("Ekle").click();
  await inDialog(/Muz/).waitFor();
  await shot("06-ekle-1-yiyecek-sec");
  await page.keyboard.type("çekird");
  await inDialog(/Muz/).waitFor({ state: "detached" });
  await shot("07-ekle-2-ara");
  await inDialog(/Kabak çekirdeği/).click();
  await page.getByRole("dialog").getByLabel("Kabuğuyla tarttım").check();
  await shot("08-ekle-3-gram");
  await shot("09-ekle-3-gram-koyu", { dark: true });
  await inDialog("Kaydet").click();
  await page.getByText("Eklendi: Kabak çekirdeği").waitFor();
  await shot("10-ekle-4-eklendi");

  await button("Ekle").click();
  await page.keyboard.type("Ev yapımı börek");
  await inDialog("Kütüphanede yok, kendim yazacağım").click();
  await page.keyboard.type("350");
  await page.getByRole("dialog").getByLabel("Protein", { exact: true }).fill("9,5");
  await shot("11-serbest-kayit");
  await page.getByRole("dialog").getByLabel("Ad", { exact: true }).fill("");
  await page.getByRole("dialog").getByLabel("Kalori", { exact: true }).fill("1.250");
  await inDialog("Kaydet").click();
  await page.getByText('gelen: "1.250"').waitFor();
  await page.locator("dialog").evaluate((dialog) => dialog.scrollTo(0, 0));
  await shot("12-hatali-form");
  await inDialog("Kapat").click();

  const last = page.getByRole("region", { name: "Kayıtlar" }).getByRole("button", { name: /Soslu makarna/ });
  await last.click();
  await shot("13-duzeltme");
  await inDialog("Kaydı sil").click();
  await page.getByText("Silindi: Soslu makarna").waitFor();
  await shot("14-silindi-geri-al");

  // Eksik verili ve sınırı aşmış gün: 18 Aralık, Parça 2'den beri kullanılan üç örnek kayıt.
  add({ eaten_at: "2026-12-18", meal: "lunch", name: "Soslu makarna", source: "label", confidence: "high", nutrients: { energy: 620, protein: 13.5, sodium: 2400 } });
  add({ eaten_at: "2026-12-18", meal: "snack", name: "Elma suyu ve ayran", nutrients: { energy: 155, protein: 1.7, sodium: 60 } });
  add({ eaten_at: "2026-12-18", meal: "snack", name: "Kabak çekirdeği", grams: 56, source: "photo_estimate", confidence: "low", nutrients: { energy: 320, protein: 16.8, magnesium: 308 } });
  await open("/?gun=2026-12-18");
  await shot("15-eksik-verili-ve-asilmis");

  // Kalori ve makro hedefleri henüz kararlaştırılmadı; konunca nasıl görüneceği.
  setTargets(claude.db, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "min", valid_from: "2026-12-19" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-19" },
      { nutrient_key: "carbs", amount: 290, type: "min", valid_from: "2026-12-19" },
      { nutrient_key: "fat", amount: 80, type: "max", valid_from: "2026-12-19" },
    ],
  });
  await open("/");
  await shot("16-kalori-hedefi-konunca");

  await open("/hesap");
  await shot("17-hesap");
  await button("Çıkış yap").click();
  await page.getByRole("button", { name: "Passkey ile giriş yap" }).waitFor();
  await shot("18-giris");

  claude.close();
  if (site.pageErrors.length > 0) throw new Error(site.pageErrors.join("\n"));
} finally {
  await site.close();
}
