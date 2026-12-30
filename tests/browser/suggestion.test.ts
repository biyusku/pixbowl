import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { getTargets, setTargets } from "../../src/server/services/targets.ts";
import { decorations } from "./plain.ts";
import { asClaude } from "./sample.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// Öneriyi hedefe çevirme (docs/parca-4c.md, "Hedefler ve profil sayfası"; ölçüt 7 ve 8).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const KEYS = ["energy", "protein", "carbs", "fat"];
const BODY = { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "maintain" } as const;

const dialog = () => page.getByRole("dialog");
const suggestionRow = () => page.locator("main").getByRole("button", { name: /^Profiline göre öneri/ });
const four = async () => {
  const { targets } = await getTargets(claude.me, {}, NOW);
  return Object.fromEntries(KEYS.map((key) => [key, targets.find((item) => item.key === key)?.target ?? null]));
};
const open = async () => {
  await page.goto(`${site.appUrl}/app/targets`);
  await suggestionRow().waitFor();
};
const approve = () => dialog().getByRole("button", { name: "Hedef yap" }).click();
const closed = () => dialog().waitFor({ state: "detached" });

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: NOW.toISOString() });
  claude = asClaude(site);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

beforeEach(async () => {
  await updateProfile(claude.me, { actor: "claude" }, BODY);
  await claude.me.db.$client.query("delete from targets where nutrient_key in ('energy', 'protein', 'carbs', 'fat')");
});

test("eksik profilde öneri yoktur, satır profil penceresine götürür; tamamlanınca elle hesaplanan örnek çıkar", async () => {
  await updateProfile(claude.me, { actor: "claude" }, { weight_kg: null });
  await open();
  expect(await suggestionRow().textContent()).toBe("Profiline göre öneriProfil eksik");
  await suggestionRow().click();
  await dialog().getByRole("heading", { name: "Profil" }).waitFor();
  expect(await dialog().innerText()).toContain("Öneri için eksik: kilo.");
  await dialog().getByLabel("Kilo", { exact: true }).fill("76");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await closed();
  // 1996 doğumlu, erkek, 178 cm, 76 kg, haftada 1–3 gün hareket, kiloyu korumak, 2026-12-19.
  expect(await suggestionRow().textContent()).toBe("Profiline göre öneri2.375 kcal");
  await suggestionRow().click();
  expect(await dialog().innerText()).toContain("Bazal metabolizman günde 1.728 kcal, günlük harcaman 2.375 kcal.");
  const values = await Promise.all(["Kalori, kcal", "Protein, g", "Karbonhidrat, g", "Yağ, g"].map((name) => dialog().getByLabel(name).inputValue()));
  expect(values).toEqual(["2375", "122", "294", "79"]);
  const types = await dialog().getByRole("combobox").evaluateAll((selects) => selects.map((select) => (select as unknown as { value: string }).value));
  expect(types).toEqual(["around", "min", "around", "around"]);
  // Yalnızca bakmak hedef yapmaz.
  await page.keyboard.press("Escape");
  await closed();
  expect(Object.values(await four())).toEqual([null, null, null, null]);
});

test("amaç kilo vermekse öneri harcamadan düşüktür ve nedeni yazar", async () => {
  await updateProfile(claude.me, { actor: "claude" }, { goal: "lose" });
  await open();
  await suggestionRow().click();
  expect(await dialog().innerText()).toContain("günlük harcaman 2.375 kcal. Amacın kilo vermek: günlük harcamanın %15 altı.");
  expect(await dialog().getByLabel("Kalori, kcal").inputValue()).toBe("2019");
  await page.keyboard.press("Escape");
  await closed();

  // 178 cm'de 57 kg: kilo verdirecek öneri çıkmaz ve neden çıkmadığı tek cümledir.
  await updateProfile(claude.me, { actor: "claude" }, { weight_kg: 57 });
  await open();
  await suggestionRow().click();
  const text = await dialog().innerText();
  expect(text).toContain("Boyuna göre kilon düşük olduğu için öneri kilonu korumaya göre hesaplandı.");
  expect(text).not.toContain("Amacın kilo vermek");
});

test("bir değer değiştirilip onaylanınca dört hedef tek işlemle yazılır", async () => {
  await open();
  await suggestionRow().click();
  await dialog().getByLabel("Protein, g").fill("130");
  await dialog().getByLabel("Yağ hedefinin türü").selectOption({ label: "En çok" });
  const sent: unknown[] = [];
  const count = (request: { method: () => string; postDataJSON: () => unknown }) => request.method() === "PUT" && sent.push(request.postDataJSON());
  page.on("request", count);
  await approve();
  await page.getByRole("status").getByText("4 hedef yazıldı, bugünden itibaren.").waitFor();
  page.off("request", count);
  expect(sent).toHaveLength(1);
  expect(await four()).toEqual({
    energy: { amount: 2375, type: "around", valid_from: TODAY },
    protein: { amount: 130, type: "min", valid_from: TODAY },
    carbs: { amount: 294, type: "around", valid_from: TODAY },
    fat: { amount: 79, type: "max", valid_from: TODAY },
  });
  const changes = (await listChanges(claude.me, { limit: 4 })).changes;
  expect(changes.map(({ entity, actor }) => `${entity} ${actor}`)).toEqual(Array(4).fill("target manual"));
  expect(new Set(changes.map(({ at }) => at)).size).toBe(1);
  expect(await page.getByRole("region", { name: "Günlük hedefler" }).innerText()).toMatch(/2\.375\s*kcal/);
});

test("biri geçersizse hiçbiri yazılmaz; hata o değerin kutusunda çıkar, ötekiler durur", async () => {
  await open();
  await suggestionRow().click();
  const carbs = dialog().getByLabel("Karbonhidrat, g");
  await dialog().getByLabel("Kalori, kcal").fill("2200");
  await carbs.fill("0");
  await approve();
  const described = async (name: string) => {
    const id = await dialog().getByLabel(name).getAttribute("aria-describedby");
    return id && page.locator(`[id="${id}"]`).textContent();
  };
  await dialog().getByText("Sıfırdan büyük bir sayı yaz.").waitFor();
  expect(await described("Karbonhidrat, g")).toBe("Sıfırdan büyük bir sayı yaz.");
  for (const name of ["Kalori, kcal", "Protein, g", "Yağ, g"]) expect(await described(name), name).toBeNull();
  expect(Object.values(await four())).toEqual([null, null, null, null]);
  expect(await dialog().getByLabel("Kalori, kcal").inputValue()).toBe("2200");

  // Boş kutu hedefi kaldırmaz; belirsiz yazım o kutuda sorulur.
  await carbs.fill("");
  await approve();
  await dialog().getByText("Boş bırakılamaz.").waitFor();
  await carbs.fill("1.250");
  const asked = await requestsDuring(page, async () => {
    await approve();
    await dialog().getByText(/iki türlü okunabilir/).waitFor();
  });
  expect(asked).toEqual([]);
  await carbs.fill("280");
  await approve();
  await closed();
  expect([(await four()).energy?.amount, (await four()).carbs?.amount]).toEqual([2200, 280]);
});

test("geçmiş günden başlatılırsa etkisi önceden yazar; besinler ayrılıyorsa hangisinde olduğu söylenir", async () => {
  await setTargets(claude.me, { actor: "claude" }, { targets: [{ nutrient_key: "protein", amount: 100, type: "min", valid_from: "2026-12-17" }] });
  await open();
  await suggestionRow().click();
  await dialog().getByLabel("Başlangıç").fill("2026-12-15");
  await dialog().getByText("Kalori, Karbonhidrat, Yağ: 15 Aralık’tan bugüne kadarki günlerin özeti de bu hedefe göre değişir.").waitFor();
  const text = await dialog().innerText();
  expect(text).toContain("Protein: Yalnızca 15 Aralık’tan 16 Aralık’a kadar (o gün dahil) günlerin özeti bu hedefe göre değişir.");
  expect(text).toContain("Protein: 17 Aralık’ta başlayan hedef (en az 100 g) yerinde kalır.");
  // Aynı gün ikinci kez: ezilecek dört değer tek cümlede yazar.
  await setTargets(claude.me, { actor: "claude" }, {
    targets: [["energy", 2400, "around"], ["protein", 120, "min"], ["carbs", 290, "around"], ["fat", 80, "around"]].map(([nutrient_key, amount, type]) => ({ nutrient_key, amount, type, valid_from: TODAY }) as never),
  });
  await open();
  await suggestionRow().click();
  await dialog()
    .getByText("Bugün başlayan şu hedeflerin yerine geçer: Kalori (yaklaşık 2.400 kcal), Protein (en az 120 g), Karbonhidrat (yaklaşık 290 g), Yağ (yaklaşık 80 g).", { exact: true })
    .waitFor();
  // Dördünde de aynı olan bir kez yazar.
  await dialog().getByLabel("Başlangıç").fill("2026-12-25");
  await dialog().getByText("Bu hedef 25 Aralık’ta başlar; o güne kadar bir şey değişmez.", { exact: true }).waitFor();
});

test("yaş ya da cinsiyet değişince farklı olan resmî değerler işaretsiz görünür; elle konan hedef ancak seçilirse değişir", async () => {
  // Kişinin kendi koyduğu iki hedef: biri resmî değerle aynı, öteki farklı.
  await setTargets(claude.me, { actor: "manual" }, {
    targets: [["iron", 30, "min"], ["fiber", 25, "min"]].map(([nutrient_key, amount, type]) => ({ nutrient_key, amount, type, valid_from: "2026-12-10" }) as never),
  });
  await updateProfile(claude.me, { actor: "manual" }, { sex: "female", birth_year: 1980 });
  const amounts = async () => {
    const { targets } = await getTargets(claude.me, {}, NOW);
    return Object.fromEntries(targets.flatMap(({ key, target }) => (target ? [[key, target.amount]] : [])));
  };
  const before = await amounts();
  await open();
  await suggestionRow().click();
  const official = dialog().getByRole("group", { name: "Yaşına ve cinsiyetine göre resmî değerler" });
  const rows = official.getByRole("checkbox");
  const texts = (await official.locator("label").allInnerTexts()).map((text) => text.replace(/\s+/g, " ").trim());
  expect(texts).toEqual([
    "C vitamini, en az 75 mg Şimdi en az 90 mg",
    "A vitamini, en az 700 mcg RAE Şimdi en az 900 mcg RAE",
    "Demir, en az 18 mg Şimdi en az 30 mg",
    "Magnezyum, en az 320 mg Şimdi en az 400 mg",
    "Çinko, en az 8 mg Şimdi en az 11 mg",
    "Potasyum, en az 2.600 mg Şimdi en az 3.400 mg",
    "Kolin, en az 425 mg Şimdi en az 550 mg",
  ]);
  expect(await official.innerText()).toContain("hamilelik ve emzirme için değildir");
  for (const row of await rows.all()) expect(await row.isChecked()).toBe(false);
  expect(await decorations(page)).toEqual([]);

  // Yalnızca magnezyum: kalori ve makrolar da, demir de olduğu gibi kalır.
  await dialog().getByRole("checkbox", { name: "Kaloriyi ve makroları yaz" }).uncheck();
  expect(await dialog().getByRole("button", { name: "Hedef yap" }).isDisabled()).toBe(true);
  await official.getByRole("checkbox", { name: /^Magnezyum/ }).check();
  await approve();
  await page.getByRole("status").getByText("1 hedef yazıldı, bugünden itibaren.").waitFor();
  expect(await amounts()).toEqual({ ...before, magnesium: 320 });
});

test("öneri penceresinde betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
