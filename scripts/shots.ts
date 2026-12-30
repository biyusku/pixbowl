/**
 * Örnek veriyle doldurulmuş sayfaların görüntülerini docs/ekran altına yazar: `pnpm shots`.
 * Saat, veri ve pencere sabittir; tasarım değişmediyse dosyalar da değişmez. Klasör her çalıştırmada baştan kurulur.
 */
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPasswordCode } from "../src/server/auth/new-password.ts";
import { oauthClient, oauthConsent } from "../src/server/db/auth-schema.ts";
import { connections } from "../src/server/db/nutrition-schema.ts";
import { updateProfile } from "../src/server/services/profile.ts";
import { setTargets } from "../src/server/services/targets.ts";
import { logWater } from "../src/server/services/water.ts";
import { addSampleHistory, clearHistory } from "../tests/browser/history-sample.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { DENIZ, enter, openSite } from "../tests/browser/site.ts";
import { drink, eat, goals } from "../tests/browser/week-sample.ts";
import { addSampleDay } from "./sample-data.ts";

const FOLDER = fileURLToPath(new URL("../docs/ekran", import.meta.url));
const PHONE = { width: 390, height: 844 };
const NARROW = { width: 360, height: 780 };
const DESKTOP = { width: 1280, height: 800 };

// Bağlantı noktası Hesap sayfasında görünür; her çalıştırmada aynı kalsın.
const PORT = 3210;

const site = await openSite({ viewport: PHONE, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce" }, PORT);
const { page } = site;

/** `whole`: ekran sayfanın ya da açık pencerenin boyu kadar uzar, alt çubuk en altta kalır. `narrow`: 360 px. */
async function shot(name: string, { whole = false, dark = false, narrow = false, desktop = false } = {}) {
  const size = desktop ? DESKTOP : narrow ? NARROW : PHONE;
  await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
  await page.setViewportSize(size);
  if (whole) {
    // Pencere ekranın en çok %94'üdür; içinin tamamı sığacak kadar uzatılır, üstünde arkasındaki sayfadan bir şerit kalır.
    const inside = await page.evaluate("document.querySelector('dialog[open]')?.scrollHeight");
    const height = Math.max(size.height, inside ? Math.ceil(Number(inside) / 0.93) : Number(await page.evaluate("document.documentElement.scrollHeight")));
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
/** Bağlantının adı istemcinin adresinden çıkar. */
const CLAUDE = "https://claude.ai/oauth/mcp-oauth-client-metadata";
/** Kişinin Claude'a verdiği izin ve onun son kullanımı; gerçek bağlanma `connect` testlerindedir. */
async function connectClaude({ me }: ReturnType<typeof asClaude>, userId: string) {
  const [given, used] = [new Date("2026-12-19T11:00:00Z"), "2026-12-19T11:20:00Z"];
  await me.db.insert(oauthClient).values({ id: "goruntu", clientId: CLAUDE, name: "Claude", redirectUris: [] }).onConflictDoNothing();
  await me.db.insert(oauthConsent).values({ id: `izin-${userId}`, clientId: CLAUDE, userId, scopes: [], createdAt: given, updatedAt: given });
  await me.db.insert(connections).values({ consent_id: `izin-${userId}`, user_id: userId, last_used_at: used });
}
const title = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
const addButton = () => page.getByRole("button", { name: "Ekle", exact: true });

try {
  rmSync(FOLDER, { recursive: true, force: true });
  mkdirSync(FOLDER, { recursive: true });
  await site.start({ clock: "2026-12-19T17:30:00Z" });
  const claude = asClaude(site);

  // Kalori hedefi örnek ekrandaki gibi "yaklaşılacak" 2.400; 10 Aralık'tan önceki günlerin hedefi yok.
  await setTargets(claude.me, { actor: "claude" }, {
    targets: [
      { nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "protein", amount: 120, type: "min", valid_from: "2026-12-10" },
      { nutrient_key: "carbs", amount: 290, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "fat", amount: 80, type: "around", valid_from: "2026-12-10" },
      { nutrient_key: "water", amount: 2000, type: "min", valid_from: "2026-12-10" },
    ],
  });
  await addSampleDay(claude, "2026-12-19");
  // Su: bugün %63, 16'sında tamam, 17'sinde hedefin çok üstü. Hedefin henüz konmadığı 5 Aralık'ta bardak yarımdır.
  await logWater(claude.me, { actor: "manual", now: new Date("2026-12-19T17:30:00Z") }, {
    drinks: [["08:10", 500], ["12:40", 250], ["16:20", 500]].map(([time, amount_ml]) => ({ amount_ml: amount_ml as number, drunk_at: `2026-12-19T${time}:00+03:00` })),
  });
  await drink(claude, "2026-12-16", 1000, 1250);
  await drink(claude, "2026-12-17", 5000, 5000, 2250);
  await drink(claude, "2026-12-05", 500);

  const add = (entry: object) =>
    claude.addEntries({ source: "database", confidence: "medium", ...entry } as Parameters<typeof claude.addEntries>[0]);
  const meal = (day: string, name: string, energy: number, hour = "13:00") =>
    add({
      eaten_at: `${day}T${hour}:00+03:00`, meal: "lunch", name,
      nutrients: { energy, protein: Math.round(energy / 22), carbs: Math.round(energy / 8.5), fat: Math.round(energy / 30), fiber: 9 },
    });
  // Kalori hedefinin altı (%42), içi (%100) ve üstü (%113).
  await meal("2026-12-17", "Mercimek çorbası ve bulgur pilavı", 1000);
  await meal("2026-12-16", "Etli kuru fasulye, pilav ve cacık", 1500);
  await meal("2026-12-16", "Tavuk dürüm ve ayran", 900, "19:30");
  await meal("2026-12-15", "Lahmacun, 3 adet", 1800);
  await meal("2026-12-15", "Künefe", 900, "21:00");
  // Hedefin henüz konmadığı gün.
  await meal("2026-12-05", "Kahvaltı tabağı", 850, "09:30");
  // Eksik verili ve sınırı aşmış gün: 18 Aralık, Parça 2'den beri kullanılan üç örnek kayıt.
  await add({ eaten_at: "2026-12-18", meal: "lunch", name: "Soslu makarna", source: "label", confidence: "high", nutrients: { energy: 620, protein: 13.5, sodium: 2400 } });
  await add({ eaten_at: "2026-12-18", meal: "snack", name: "Elma suyu ve ayran", nutrients: { energy: 155, protein: 1.7, sodium: 60 } });
  await add({ eaten_at: "2026-12-18", meal: "snack", name: "Kabak çekirdeği", grams: 56, source: "photo_estimate", confidence: "low", nutrients: { energy: 320, protein: 16.8, magnesium: 308 } });

  // Bugün: dolu gün, iki temada, 360 px'te ve sayfanın tamamı.
  await open("/app");
  await page.getByRole("region", { name: "Ne yedin" }).waitFor();
  await shot("01-bugun-acik");
  await shot("02-bugun-koyu", { dark: true });
  await shot("03-bugun-360", { narrow: true });
  await shot("04-bugun-360-koyu", { narrow: true, dark: true });
  await shot("05-bugun-tamami", { whole: true });
  await page.getByRole("button", { name: /^Tüm besinler/ }).click();
  await shot("06-bugun-tum-besinler", { whole: true });
  await shot("07-bugun-tum-besinler-koyu", { whole: true, dark: true });

  await open("/app?day=2026-12-20");
  await shot("08-bos-gun");
  await open("/app?day=2026-12-05");
  await shot("09-hedefsiz-gun");
  await open("/app?day=2026-12-17");
  await shot("10-kalori-hedefin-altinda");
  await open("/app?day=2026-12-16");
  await shot("11-kalori-araliginda");
  await open("/app?day=2026-12-15");
  await shot("12-kalori-hedefin-ustunde");
  await open("/app?day=2026-12-18");
  await shot("13-verisi-eksik-gun", { whole: true });

  // Yükleniyor: sunucu yanıtları bekletilir. Açılamadı: sunucuya ulaşılamaz.
  await page.route("**/api/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.continue().catch(() => {});
  });
  await page.goto(`${site.appUrl}/app`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(600);
  await shot("14-yukleniyor");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/api/**", (route) => route.abort());
  await page.goto(`${site.appUrl}/app`);
  await page.getByRole("heading", { name: "Gün açılamadı" }).waitFor();
  await shot("15-acilamadi");
  await page.unrouteAll();

  // Ekleme, üç dokunuş: yiyecek, miktar, kaydet.
  await open("/app");
  await addButton().click();
  await inDialog(/Muz/).waitFor();
  await shot("16-ekle-1-liste");
  await page.keyboard.type("çekird");
  await inDialog(/Muz/).waitFor({ state: "detached" });
  await shot("17-ekle-2-ara");
  await inDialog(/Kabak çekirdeği/).click();
  // Porsiyonu olan yiyecek 1 porsiyonla açılır; kabuk yalnızca gramda sorulur.
  await shot("porsiyon-01");
  await shot("porsiyon-02-koyu", { dark: true });
  await shot("porsiyon-03-360", { narrow: true });
  await dialog().getByText("Gram", { exact: true }).click();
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
  // Gece saati: kaydın hangi güne yazılacağı sorulur.
  await dialog().getByLabel("Saat", { exact: true }).fill("03:30");
  await shot("27-duzeltme-gun-sorusu");
  await inDialog("Kaydı sil").click();
  await page.getByText("Silindi: Kabak çekirdeği").waitFor();
  await shot("28-silindi-geri-al");

  // Su: penceresi, tamamlanan ve taşan kart, tek dokunuşla ekleme.
  const openWater = () => page.getByRole("button", { name: /litre su/ }).click();
  await open("/app");
  await openWater();
  await dialog().waitFor();
  await shot("su-01-pencere", { whole: true });
  await shot("su-02-pencere-koyu", { whole: true, dark: true });
  await shot("su-03-pencere-360", { whole: true, narrow: true });
  await inDialog("Kapat").click();
  await page.getByRole("button", { name: /su ekle$/ }).click();
  await page.getByText(/^Su eklendi/).waitFor();
  await shot("su-04-eklendi");
  await open("/app?day=2026-12-16");
  await shot("su-05-tamam-360-koyu", { narrow: true, dark: true });
  await open("/app?day=2026-12-17");
  await shot("su-06-hedefin-cok-ustunde-360", { narrow: true });
  await open("/app?day=2026-12-20");
  await shot("su-07-bos-gun-360-koyu", { narrow: true, dark: true });

  // Hafta. Günler toptan yazılır: her besinin değeri kaloriyle orantılıdır, `extra` ondan ayrılanları söyler.
  await claude.me.db.$client.query("delete from entry_nutrients; delete from entries; delete from targets where valid_from = '2026-12-10'");
  const fullDay = (day: string, energy: number, extra: Record<string, number> = {}) =>
    eat(claude, day, {
      energy, protein: energy / 20, carbs: energy / 8.5, fat: energy / 30, fiber: energy / 90, vitamin_c: energy / 20, vitamin_a: energy / 3,
      vitamin_d: energy / 900, calcium: energy / 5, iron: energy / 150, magnesium: energy / 9, zinc: energy / 200, potassium: energy / 1.1,
      sodium: energy * 1.05, vitamin_b12: energy / 900, choline: energy / 6, vitamin_b6: energy / 1500, folate: energy / 9, ...extra,
    });
  await goals(claude, ["energy", 2000, "around", "2026-11-01"], ["energy", 2400, "around", "2026-12-03"], ["protein", 120, "min", "2026-11-01"], ["carbs", 290, "around", "2026-11-01"], ["fat", 80, "around", "2026-11-01"]);
  // Bu hafta: çarşamba kayıt yok, perşembe yarım, bugün cumartesi.
  await fullDay("2026-12-14", 2310, { vitamin_e: 6 });
  await fullDay("2026-12-15", 2580, { omega3_epa_dha: 300 });
  await fullDay("2026-12-17", 1100);
  await fullDay("2026-12-18", 2490, { vitamin_e: 12, sodium: 4000, vitamin_d: 16 });
  await eat(claude, "2026-12-19", { energy: 1450, protein: 70, carbs: 160, fat: 52, fiber: 14, sodium: 1700, calcium: 420 }, { confidence: "low", source: "photo_estimate" });
  // Yedi günü de dolu hafta.
  for (const [index, energy] of [2350, 2450, 2280, 2520, 2400, 3050, 2190].entries()) await fullDay(`2026-12-${String(7 + index).padStart(2, "0")}`, energy);
  // Hedefin perşembe günü 2.000'den 2.400'e çıktığı hafta.
  for (const [day, energy] of [["2026-11-30", 2050], ["2026-12-01", 2150], ["2026-12-02", 2420], ["2026-12-03", 2380], ["2026-12-04", 2300], ["2026-12-05", 1750]] as const) await fullDay(day, energy);
  // Eksik verili hafta: günün ikinci kaydında yalnızca kalori var, bir günün kalorisi hiç bilinmiyor.
  for (const [day, energy] of [["2026-11-23", 1500], ["2026-11-24", 1700], ["2026-11-26", 1300]] as const) {
    await fullDay(day, energy);
    await eat(claude, day, { energy: 420 });
  }
  await eat(claude, "2026-11-25", { protein: 40, sodium: 900 });
  await fullDay("2026-11-27", 1900);
  await eat(claude, "2026-11-27", { protein: 12 });

  const allNutrients = () => page.getByRole("button", { name: /^Tüm besinler/ });
  const openWeek = async (day = "") => {
    await open(`/app/week${day && `?day=${day}`}`);
    await page.getByRole("region", { name: "Haftanın özeti" }).waitFor();
  };
  await openWeek();
  await shot("29-hafta-bugun-dahil");
  await shot("30-hafta-koyu", { dark: true });
  await shot("31-hafta-360", { narrow: true });
  await shot("32-hafta-360-koyu", { narrow: true, dark: true });
  await shot("33-hafta-tamami", { whole: true });
  await allNutrients().click();
  await shot("34-hafta-tum-besinler", { whole: true });
  await page.getByRole("button", { name: /^Kalsiyum/ }).click();
  await shot("35-hafta-acilmis-satir", { whole: true });
  await shot("36-hafta-acilmis-satir-koyu", { whole: true, dark: true });
  await shot("37-hafta-acilmis-satir-360", { whole: true, narrow: true });
  await openWeek("2026-12-07");
  await shot("38-hafta-dolu", { whole: true });
  await openWeek("2026-12-03");
  await shot("39-hafta-hedefi-degismis", { whole: true });
  await openWeek("2026-11-23");
  await shot("40-hafta-eksik-verili", { whole: true });
  await openWeek("2026-11-09");
  await shot("41-hafta-bos");

  // Hedefler. Önce boş profil, sonra dolusu; kalori hedefi en son kaldırılır.
  const openTargets = async () => {
    await open("/app/targets");
    await page.getByRole("region", { name: "Günlük hedefler" }).waitFor();
  };
  const row = (name: string) => page.locator("main").getByRole("button", { name: new RegExp(`^${name}`) });
  await openTargets();
  await shot("42-hedefler-profili-eksik");
  await row("Profil ").click();
  await shot("43-profil-bos", { whole: true });
  await updateProfile(claude.me, { actor: "claude" }, { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "maintain" });
  await openTargets();
  await shot("44-hedefler");
  await shot("45-hedefler-koyu", { dark: true });
  await shot("46-hedefler-360", { narrow: true });
  await shot("47-hedefler-360-koyu", { narrow: true, dark: true });
  await shot("48-hedefler-tamami", { whole: true });
  await row("Profil ").click();
  await shot("49-profil", { whole: true });
  await shot("50-profil-koyu", { whole: true, dark: true });
  await inDialog("Kapat").click();
  await row("Profiline göre öneri").click();
  // Geçmiş okunup etkisi yazılmadan düğme açılmaz.
  await dialog().locator("button[type=submit]:enabled").waitFor();
  await shot("51-oneri", { whole: true });
  await shot("52-oneri-koyu", { whole: true, dark: true });
  await shot("53-oneri-360", { whole: true, narrow: true });
  await inDialog("Kapat").click();

  const past = () => dialog().getByRole("heading", { name: "Geçmiş" }).waitFor();
  await row("Sodyum").click();
  await past();
  await shot("54-hedef-penceresi");
  await shot("55-hedef-penceresi-koyu", { dark: true });
  await dialog().getByLabel("Günde kaç mg").fill("2000");
  await dialog().getByLabel("Başlangıç").fill("2026-12-15");
  await dialog().getByText(/özeti de bu hedefe göre değişir/).waitFor();
  await shot("56-hedef-gecmis-tarih");
  await shot("57-hedef-gecmis-tarih-360", { narrow: true });
  await inDialog("Hedefi kaldır").click();
  await shot("58-hedef-kaldirma");
  await inDialog("Kapat").click();
  // Eski, bugünkü ve henüz başlamamış hedefler bir arada.
  await goals(claude, ["energy", 2500, "around", "2026-12-28"]);
  await openTargets();
  await row("Kalori").first().click();
  await past();
  await shot("59-hedef-gecmisiyle", { whole: true });
  await inDialog("Kapat").click();
  await row("Su").click();
  await inDialog("Kaydet").click();
  await dialog().getByText("Boş bırakılamaz.").waitFor();
  await shot("60-hedef-hatali");
  await claude.me.db.$client.query("delete from targets where nutrient_key = 'energy'");
  await openTargets();
  await shot("61-hedefler-kalori-hedefsiz");

  // Geçmiş: önce hiç değişiklik yokken, sonra örnek ekranın verisiyle.
  await clearHistory(claude);
  await open("/app/history");
  await shot("62-gecmis-bos");
  await addSampleHistory(claude);
  await open("/app/history");
  await shot("63-gecmis");
  await shot("64-gecmis-koyu", { dark: true });
  await shot("65-gecmis-360", { narrow: true });
  await shot("66-gecmis-tamami", { whole: true });
  const details = async (change: RegExp, name: string) => {
    await page.locator("main").getByRole("button", { name: change }).click();
    await dialog().waitFor();
    await shot(name, { whole: true });
  };
  await details(/^Tavuk göğsü.*düzelttin/, "67-gecmis-ayrinti-duzeltme");
  await shot("68-gecmis-ayrinti-duzeltme-koyu", { whole: true, dark: true });
  await shot("69-gecmis-ayrinti-duzeltme-360", { whole: true, narrow: true });
  await inDialog("Kapat").click();
  await details(/^Ev yapımı/, "70-gecmis-ayrinti-ekleme");
  await inDialog("Kapat").click();
  await details(/^Sodyum/, "71-gecmis-ayrinti-hedef");
  await inDialog("Kapat").click();

  await logWater(claude.me, { actor: "manual", now: new Date("2026-12-19T17:00:00Z") }, { drinks: [{ amount_ml: 250 }] });
  await open("/app/history");
  await details(/^Su, 250 ml/, "su-08-gecmis-ayrinti");
  await inDialog("Kapat").click();

  // Yiyeceği kütüphaneden çıkarma; pencere kapanınca bildirimden geri alınır.
  await open("/app");
  await addButton().click();
  await inDialog(/Tavuk göğsü/).click();
  await inDialog("Kütüphaneden çıkar").click();
  await page.getByText("Kütüphaneden çıkarıldı: Tavuk göğsü").waitFor();
  await shot("cikarma-01-geri-al");
  await shot("cikarma-02-geri-al-360-koyu", { narrow: true, dark: true });

  // Hesap'ın üç hali. Testin tarayıcısında teklif kendiliğinden gelmez, Chrome'unkiyle aynı olay gönderilir.
  await open("/app/account");
  await shot("72-hesap");
  await shot("73-hesap-koyu", { dark: true });
  await page.evaluate("dispatchEvent(Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt: async () => {} }))");
  await page.getByRole("button", { name: "Ana ekrana ekle" }).waitFor();
  await shot("74-hesap-telefona-ekle");

  // Claude'un izin isteği: önce girişliyken onay, çıkış yaptıktan sonra aynı istekle Giriş.
  const fromClaude = new URL("/api/auth/oauth2/authorize", site.appUrl);
  fromClaude.search = new URLSearchParams({
    response_type: "code",
    client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    scope: "nutrition:read nutrition:write offline_access",
    state: "goruntu",
    resource: `${site.appUrl}/mcp`,
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
  }).toString();
  await page.goto(fromClaude.href);
  await page.getByText("Başka hesapla gir").waitFor();
  await shot("76-onay", { whole: true });
  await shot("77-onay-360-koyu", { whole: true, narrow: true, dark: true });
  await shot("78-onay-masaustu", { desktop: true });

  await open("/app/account");
  await shot("79-hesap-masaustu", { desktop: true });
  await page.getByRole("button", { name: "Hesabı sil", exact: true }).click();
  await dialog().waitFor();
  await shot("80-hesap-sil");
  await shot("81-hesap-sil-360-koyu", { narrow: true, dark: true });
  await shot("82-hesap-sil-masaustu", { desktop: true });
  await open("/app/account");
  await page.getByRole("button", { name: /^Parolayı değiştir/ }).click();
  await dialog().waitFor();
  await shot("83-hesap-parola");
  await shot("83-hesap-parola-360-koyu", { narrow: true, dark: true });

  // Claude bağlıyken Hesap ve bağlantıyı kesmek.
  await connectClaude(claude, site.userId);
  await open("/app/account");
  await page.getByText("Claude bağlı", { exact: true }).waitFor();
  await shot("91-hesap-claude-bagli");
  await shot("92-hesap-claude-bagli-360-koyu", { narrow: true, dark: true });
  await page.getByRole("button", { name: "Bağlantıyı kes" }).click();
  await dialog().waitFor();
  await shot("93-hesap-baglanti-kesme");
  await inDialog("Bağlantıyı kes").click();
  await dialog().waitFor({ state: "detached" });

  // iPhone'da Hesap'ın aynı bölümü yolu söyleyen cümledir; site iPhone'u tarayıcının adından tanır. Ad geri dönmez, o yüzden sonda.
  await page.addInitScript("Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1' })");
  await open("/app/account");
  await page.getByText(/Paylaş’a, sonra/).waitFor();
  await shot("75-hesap-iphone");
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await title("Giriş yap");
  await shot("84-giris");
  await shot("85-giris-360-koyu", { narrow: true, dark: true });
  await shot("86-giris-masaustu", { desktop: true });
  await enter(page, DENIZ.email, { password: "yanlış parola" });
  await page.getByRole("alert").waitFor();
  await shot("87-giris-hata", { whole: true });
  await open("/app/login?deleted");
  await shot("88-giris-hesap-silindi");
  await page.goto(fromClaude.href);
  await title("Giriş yap");
  await shot("89-giris-claude");
  await page.getByRole("link", { name: "Hesap aç" }).click();
  await title("Hesap aç");
  await shot("kayit-04-claude");
  await open("/app/error?error=access_denied");
  await shot("90-hata");

  await open("/app/signup");
  await shot("kayit-01");
  await shot("kayit-02-360-koyu", { narrow: true, dark: true });
  await shot("kayit-03-masaustu", { desktop: true });
  await enter(page, DENIZ.email, { button: "Hesap aç" });
  await page.getByRole("alert").waitFor();
  await shot("kayit-05-hesap-var", { whole: true });

  // Parolasını unutan kişi: ne yapacağı, yollanan bağlantı ve artık geçmeyen bağlantı.
  await open("/app/login");
  await page.getByRole("button", { name: "Parolamı unuttum" }).click();
  await shot("parola-01-unuttum", { whole: true });
  await open("/app/reset-password");
  await shot("parola-04-gecmeyen-baglanti");
  await open("/app/login");
  await open(`/app/reset-password#${await createPasswordCode(claude.me.db, DENIZ.email)}`);
  await shot("parola-02-yeni");
  await shot("parola-03-yeni-360-koyu", { narrow: true, dark: true });

  // İlk açılış: yeni bir kişi, tanıtımdan Claude'un bağlandığı ana kadar.
  await page.goto(`${site.appUrl}/app`);
  await title("Yazman yeter");
  await shot("ilk-01-tanitim", { whole: true });
  await shot("ilk-02-tanitim-koyu", { whole: true, dark: true });
  await shot("ilk-03-tanitim-360", { whole: true, narrow: true });
  await shot("ilk-04-tanitim-masaustu", { desktop: true });
  await shot("ilk-04-tanitim-masaustu-koyu", { desktop: true, dark: true });
  await open("/privacy");
  await shot("ilk-05-gizlilik", { whole: true });
  await shot("ilk-06-gizlilik-360-koyu", { narrow: true, dark: true });
  await open("/app/signup");
  await enter(page, "yeni@example.com", { button: "Hesap aç" });
  await title("Başlamadan önce");
  await page.getByRole("checkbox").first().check();
  await shot("ilk-07-riza", { whole: true });
  await shot("ilk-08-riza-360-koyu", { whole: true, narrow: true, dark: true });
  await page.getByRole("checkbox").last().check();
  await page.getByRole("button", { name: "Devam et" }).click();
  await title("Hedeflerin için");
  const choose = (name: string) => page.locator("label").getByText(name, { exact: true }).click();
  await choose("Kadın");
  await page.getByLabel("Doğum yılı").fill("1994");
  await page.getByLabel("Boy, cm").fill("165");
  await page.getByLabel("Kilo, kg").fill("62");
  await choose("Az hareketli");
  await choose("Korumak");
  await shot("ilk-09-profil", { whole: true });
  await shot("ilk-10-profil-360-koyu", { whole: true, narrow: true, dark: true });
  await page.getByRole("button", { name: "Hedeflerimi hesapla" }).click();
  await title("Hedeflerin hazır");
  await shot("ilk-11-hedefler", { whole: true });
  await shot("ilk-12-hedefler-360-koyu", { whole: true, narrow: true, dark: true });
  await page.getByRole("button", { name: /^Öteki 13 hedef/ }).click();
  await shot("ilk-13-hedefler-hepsi", { whole: true });
  await page.getByRole("button", { name: "Bunlarla başla" }).click();
  await title("AI asistanını bağla");
  await page.getByText("Bağlantı bekleniyor").waitFor();
  await shot("ilk-14-bagla", { whole: true });
  await shot("ilk-15-bagla-360-koyu", { whole: true, narrow: true, dark: true });
  await page.locator("label", { hasText: "ChatGPT" }).click();
  await shot("ilk-14-bagla-chatgpt", { whole: true });
  await shot("ilk-15-bagla-chatgpt-360-koyu", { whole: true, narrow: true, dark: true });
  const { rows: [newcomer] } = await claude.me.db.$client.query<{ id: string }>("select id from \"user\" where email = 'yeni@example.com'");
  await connectClaude(claude, newcomer!.id);
  await page.reload();
  await title("Claude bağlandı");
  await shot("ilk-16-baglandi", { whole: true });
  await shot("ilk-17-baglandi-koyu", { whole: true, dark: true });
  await shot("ilk-18-baglandi-masaustu", { desktop: true });
  await open("/app/connect");
  await page.getByText("yeni bağlantı bekleniyor").waitFor();
  await shot("ilk-19-bagla-zaten-bagli");

  await claude.close();
  if (site.pageErrors.length > 0) throw new Error(site.pageErrors.join("\n"));
} finally {
  await site.close();
}
