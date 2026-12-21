/**
 * Örnek veriyle doldurulmuş sayfaların telefon boyutundaki görüntülerini docs/ekran altına yazar: `pnpm shots`.
 * Saat, veri ve pencere sabittir; tasarım değişmediyse dosyalar da değişmez. Klasör her çalıştırmada baştan kurulur.
 */
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTargets } from "../src/server/services/targets.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { openSite } from "../tests/browser/site.ts";
import { addSampleDay } from "./sample-data.ts";

const FOLDER = fileURLToPath(new URL("../docs/ekran", import.meta.url));
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 360, height: 780 };

// Bağlantı noktası Hesap sayfasında görünür; her çalıştırmada aynı kalsın.
const PORT = 3210;

const site = await openSite({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce" }, PORT);
const { page } = site;

/** `whole`: pencere sayfa boyu kadar uzar, alt çubuk en altta kalır. `narrow`: 360 px. */
async function shot(name: string, { whole = false, dark = false, narrow = false } = {}) {
  const size = narrow ? NARROW : PHONE;
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.setViewportSize(size);
  if (whole) {
    const height = Number(await page.evaluate("document.documentElement.scrollHeight"));
    await page.setViewportSize({ ...size, height });
  }
  await page.evaluate("document.fonts.ready");
  // Sahne görseli yüklenmeden çekilmesin.
  await page.evaluate("Promise.all([...document.images].map((image) => image.decode().catch(() => {})))");
  await page.screenshot({ path: join(FOLDER, `${name}.png`), animations: "disabled", caret: "hide" });
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ colorScheme: "light" });
}

const dialog = () => page.getByRole("dialog");
const inDialog = (name: string | RegExp) => dialog().getByRole("button", { name });
const open = async (path: string) => {
  await page.goto(`${site.appUrl}${path}`);
  await page.locator("main h1").waitFor();
};
const addButton = () => page.getByRole("button", { name: "Ekle", exact: true });

try {
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  const claude = asClaude(site.databasePath);

  // Kalori hedefi örnek ekrandaki gibi "yaklaşılacak" 2.400; 10 Aralık'tan önceki günlerin hedefi yok.
  setTargets(claude.db, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-10" },
      { nutrient_key: "carbs", amount: 290, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "fat", amount: 80, type: "around", valid_from: "2026-12-10" },
    ],
  });
  addSampleDay(claude, "2026-12-19");

  const add = (entry: object) =>
    claude.addEntries({ source: "database", confidence: "medium", ...entry } as Parameters<typeof claude.addEntries>[0]);
  const meal = (day: string, name: string, energy: number, hour = "13:00") =>
    add({
      eaten_at: `${day}T${hour}:00+03:00`, meal: "lunch", name,
      nutrients: { energy, protein: Math.round(energy / 22), carbs: Math.round(energy / 8.5), fat: Math.round(energy / 30), fiber: 9 },
    });
  // Kalori hedefinin altı (%42), içi (%100) ve üstü (%113).
  meal("2026-12-17", "Mercimek çorbası ve bulgur pilavı", 1000);
  meal("2026-12-16", "Etli kuru fasulye, pilav ve cacık", 1500);
  meal("2026-12-16", "Tavuk dürüm ve ayran", 900, "19:30");
  meal("2026-12-15", "Lahmacun, 3 adet", 1800);
  meal("2026-12-15", "Künefe", 900, "21:00");
  // Hedefin henüz konmadığı gün.
  meal("2026-12-05", "Kahvaltı tabağı", 850, "09:30");
  // Eksik verili ve sınırı aşmış gün: 18 Aralık, Parça 2'den beri kullanılan üç örnek kayıt.
  add({ eaten_at: "2026-12-18", meal: "lunch", name: "Soslu makarna", source: "label", confidence: "high", nutrients: { energy: 620, protein: 13.5, sodium: 2400 } });
  add({ eaten_at: "2026-12-18", meal: "snack", name: "Elma suyu ve ayran", nutrients: { energy: 155, protein: 1.7, sodium: 60 } });
  add({ eaten_at: "2026-12-18", meal: "snack", name: "Kabak çekirdeği", grams: 56, source: "photo_estimate", confidence: "low", nutrients: { energy: 320, protein: 16.8, magnesium: 308 } });

  // Bugün: dolu gün, iki temada, 360 px'te ve sayfanın tamamı.
  await open("/");
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();
  await shot("01-bugun-acik");
  await shot("02-bugun-koyu", { dark: true });
  await shot("03-bugun-360", { narrow: true });
  await shot("04-bugun-360-koyu", { narrow: true, dark: true });
  await shot("05-bugun-tamami", { whole: true });
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  await shot("06-bugun-tum-besinler", { whole: true });
  await shot("07-bugun-tum-besinler-koyu", { whole: true, dark: true });

  await open("/?gun=2026-12-20");
  await shot("08-bos-gun");
  await open("/?gun=2026-12-05");
  await shot("09-hedefsiz-gun");
  await open("/?gun=2026-12-17");
  await shot("10-kalori-hedefin-altinda");
  await open("/?gun=2026-12-16");
  await shot("11-kalori-araliginda");
  await open("/?gun=2026-12-15");
  await shot("12-kalori-hedefin-ustunde");
  await open("/?gun=2026-12-18");
  await shot("13-verisi-eksik-gun", { whole: true });

  // Yükleniyor: sunucu yanıtları bekletilir. Açılamadı: sunucuya ulaşılamaz.
  await page.route("**/api/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.continue().catch(() => {});
  });
  await page.goto(site.appUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(600);
  await shot("14-yukleniyor");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/api/**", (route) => route.abort());
  await page.goto(site.appUrl);
  await page.getByRole("heading", { name: "Gün açılamadı" }).waitFor();
  await shot("15-acilamadi");
  await page.unrouteAll();

  // Ekleme, üç dokunuş: yiyecek, miktar, kaydet.
  await open("/");
  await addButton().click();
  await inDialog(/Muz/).waitFor();
  await shot("16-ekle-1-liste");
  await page.keyboard.type("çekird");
  await inDialog(/Muz/).waitFor({ state: "detached" });
  await shot("17-ekle-2-ara");
  await inDialog(/Kabak çekirdeği/).click();
  await dialog().getByLabel("Kabuğuyla tarttım").check();
  await shot("18-ekle-3-miktar");
  await shot("19-ekle-3-miktar-koyu", { dark: true });
  await shot("20-ekle-3-miktar-360", { narrow: true });
  await inDialog("Kaydet").click();
  await page.getByText("Eklendi: Kabak çekirdeği").waitFor();
  await shot("21-ekle-4-eklendi");

  // Serbest kayıt: aranan ad ad kutusuna taşınır.
  await addButton().click();
  await page.keyboard.type("Ev yapımı börek");
  await dialog().getByText("Serbest kayıt", { exact: true }).click();
  await dialog().getByLabel("Kalori", { exact: true }).fill("350");
  await dialog().getByLabel("Protein", { exact: true }).fill("9,5");
  await shot("22-serbest-kayit");
  // Sunucunun reddettiği form: iletiler insan içindir.
  await dialog().getByLabel("Ad", { exact: true }).fill("");
  await dialog().getByLabel("Kalori", { exact: true }).fill("-5");
  await inDialog("Kaydet").click();
  await dialog().getByText("Boş bırakılamaz.", { exact: true }).waitFor();
  await dialog().evaluate((element) => element.scrollTo(0, 0));
  await shot("23-hatali-form");
  // "1.250" sunucuya gitmeden sorulur.
  await dialog().getByLabel("Ad", { exact: true }).fill("Ev yapımı börek");
  await dialog().getByLabel("Kalori", { exact: true }).fill("1.250");
  await inDialog("Kaydet").click();
  await dialog().getByText(/iki türlü okunabilir/).waitFor();
  await dialog().getByLabel("Kalori", { exact: true }).scrollIntoViewIfNeeded();
  await shot("24-hatali-form-1250");
  await inDialog("Kapat").click();

  // Düzeltme ve silme.
  await page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name: "Kabak çekirdeği" }).first().getByRole("button").click();
  await dialog().waitFor();
  await shot("25-duzeltme");
  await shot("26-duzeltme-koyu", { dark: true });
  await dialog().evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await shot("27-duzeltme-alti");
  await inDialog("Kaydı sil").click();
  await page.getByText("Silindi: Kabak çekirdeği").waitFor();
  await shot("28-silindi-geri-al");

  await open("/hesap");
  await shot("29-hesap");
  await shot("30-hesap-koyu", { dark: true });
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await page.getByRole("button", { name: "Passkey ile giriş yap" }).waitFor();
  await shot("31-giris");
  await open("/kurulum");
  await shot("32-kurulum");
  await open("/hata?error=access_denied");
  await shot("33-hata");

  claude.close();
  if (site.pageErrors.length > 0) throw new Error(site.pageErrors.join("\n"));
} finally {
  await site.close();
}
