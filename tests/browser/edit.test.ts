import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { listEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { entriesById, freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { asClaude } from "./sample.ts";
import { openSite, type Site } from "./site.ts";

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const dialog = () => page.getByRole("dialog");
const field = (label: string) => dialog().getByLabel(label, { exact: true });
const save = async () => {
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().waitFor({ state: "detached" });
};
const entry = (name: string) => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem", { name, exact: true });
const open = async (name: string) => {
  await entry(name).getByRole("button").click();
  await dialog().waitFor();
};
const headline = () => page.getByRole("region", { name: "Günün özeti" }).innerText();
const saved = async (id: number) => (await listEntries(claude.me, { include_deleted: true })).entries.find((item) => item.id === id);
let seeds: number;
let soup: number;

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: "2026-12-19T12:00:00Z" });
  claude = asClaude(site);
  await claude.addFoods(PUMPKIN_SEEDS);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

/** Okuma istekleri; yazmadan sonra sayfanın yeniden okumadığını görmek için sayılır. */
let reads: string[] = [];

beforeEach(async () => {
  await claude.me.db.$client.query("delete from entry_nutrients; delete from entries");
  [seeds = 0, soup = 0] = (await claude
    .addEntries(
      libraryEntry({ grams: 100, eaten_at: "2026-12-19T10:00:00+03:00" }),
      freeEntry({ nutrients: { energy: 180, protein: 9, iron: 2 }, note: "Evde" }),
    ))
    .map(({ id }) => id);
  await page.goto(`${site.appUrl}/app`);
  await entry("Kabak çekirdeği").waitFor();
  reads = [];
  page.removeAllListeners("request");
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/api/")) reads.push(request.url());
  });
});

test("gram ve öğün düzeltilir; sayfa yanıttaki özetle, yeniden okumadan güncellenir", async () => {
  expect(await headline()).toContain("754");
  await open("Kabak çekirdeği");
  expect(await field("Gram").inputValue()).toBe("100");
  await field("Gram").fill("50");
  await dialog().getByText("Kahvaltı").click();
  await save();
  expect(await page.getByRole("region", { name: "Kahvaltı" }).textContent()).toMatch(/287 kcal[\s\S]*Kabak çekirdeği 50 g/);
  expect(await headline()).toContain("467");
  expect(reads).toEqual([]);
  expect(await saved(seeds)).toMatchObject({ grams: 50, meal: "breakfast", confidence: "high", created_by: "claude" });
  expect((await listChanges(claude.me)).changes[0]).toMatchObject({ actor: "manual", action: "update" });
});

test("tartım biçimi değişince kayıt yenen grama göre yeniden hesaplanır", async () => {
  await open("Kabak çekirdeği");
  await field("Kabuğuyla tarttım").check();
  await save();
  expect(await entry("Kabak çekirdeği").innerText()).toMatch(/^Kabak çekirdeği 100 g\s+402/);
  // Kabuklu tartım ve yenen miktar satırda değil, pencerededir.
  await open("Kabak çekirdeği");
  expect(await dialog().innerText()).toContain("Şimdi: 402 kcal, 100 g kabuğuyla, yenen 70 g");
  expect(await field("Kabuğuyla tarttım").isChecked()).toBe(true);
});

test("satırda yazmayan her ayrıntı pencerededir: saat, tartım, miktarın yazılışı, tahmin, not", async () => {
  await claude.addEntries(
    libraryEntry({ grams: 80, grams_basis: "with_shell", quantity_text: "2 küçük paket", confidence: "low", note: "Yolda", meal: "breakfast", eaten_at: "2026-12-19T09:15:00+03:00" }),
  );
  await page.goto(`${site.appUrl}/app`);
  const row = page.getByRole("region", { name: "Kahvaltı" }).getByRole("listitem");
  expect(await row.innerText()).toMatch(/^Kabak çekirdeği 80 g, tahmin\s+321\s+kcal$/);
  await row.getByRole("button").click();
  expect(await dialog().innerText()).toMatch(/Şimdi: 321 kcal, 80 g kabuğuyla, yenen 56 g, 2 küçük paket\s+Not: Yolda/);
  expect(await field("Saat").inputValue()).toBe("09:15");
  expect(await field("Kabuğuyla tarttım").isChecked()).toBe(true);
  expect(await field("Değerler tahmin").isChecked()).toBe(true);
  await dialog().getByRole("button", { name: "Kapat" }).click();
});

test("serbest kayıtta yalnızca değişen değer gider; silinen değer sıfır değil veri yok olur", async () => {
  await open("Mercimek çorbası");
  expect(await field("Demir").isVisible()).toBe(true);
  expect(await dialog().innerText()).toContain("Evde");
  await field("Ad").fill("Ezogelin");
  await field("Kalori").fill("200,5");
  await field("Protein").fill("");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ name: "Ezogelin", nutrients: { energy: 200.5, protein: null } });
  expect(await entry("Ezogelin").textContent()).toContain("201 kcal");
  expect((await entriesById(claude.me, [soup]))[0]?.nutrients).toEqual({ energy: 200.5, iron: 2 });
});

test("kutular kaydın kendi değerini gösterir, liste ve toplam sade kalır; dokunulmayan kutu değeri değiştirmez", async () => {
  const nutrients = { energy: 412.56789, fiber: 2.3, iron: 1.23456 };
  await claude.addEntries(freeEntry({ name: "Bulgur", nutrients }));
  await page.goto(`${site.appUrl}/app`);
  expect(await entry("Bulgur").textContent()).toContain("413 kcal");
  await open("Bulgur");
  expect(await dialog().innerText()).toContain("Şimdi: 413 kcal");
  expect(await field("Kalori").inputValue()).toBe("412,57");
  expect(await field("Lif").inputValue()).toBe("2,3");
  expect(await field("Demir").inputValue()).toBe("1,235");
  await field("Protein").fill("4");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ nutrients: { protein: 4 } });
  const id = (await listEntries(claude.me, { query: "Bulgur" })).entries[0]!.id;
  expect((await entriesById(claude.me, [id]))[0]?.nutrients).toEqual({ ...nutrients, protein: 4 });

  const writes: string[] = [];
  page.on("request", (request) => request.method() !== "GET" && writes.push(request.method()));
  await open("Bulgur");
  await save();
  expect(writes).toEqual([]);
});

test("başka güne taşınan kayıt saatini korur, listeden ve toplamdan düşer, nerede olduğu söylenir", async () => {
  await open("Kabak çekirdeği");
  expect(await field("Gün").inputValue()).toBe("2026-12-19");
  expect(await field("Saat").inputValue()).toBe("10:00");
  await field("Gün").fill("2026-12-18");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ eaten_at: "2026-12-18T10:00:00+03:00" });
  expect(await entry("Kabak çekirdeği").count()).toBe(0);
  expect(await headline()).toContain("180");
  await page.getByRole("status").getByRole("link", { name: "18 Aralık Cuma" }).click();
  await page.getByRole("heading", { name: "Dün", level: 1, exact: true }).waitFor();
  await open("Kabak çekirdeği");
  expect(await field("Saat").inputValue()).toBe("10:00");
  expect(Date.parse((await saved(seeds))?.eaten_at ?? "")).toBe(Date.parse("2026-12-18T07:00:00Z"));
  expect((await saved(seeds))?.day).toBe("2026-12-18");
});

/** Gün sorusu: görünen seçenekler ve seçili olan; soru yoksa null. */
const dayQuestion = async () => {
  const group = dialog().getByRole("group", { name: "Hangi güne yazılsın?" });
  if ((await group.count()) === 0) return null;
  const options = await group.getByRole("radio").all();
  const checked = await Promise.all(options.map((option) => option.isChecked()));
  return { days: await group.locator("label").allInnerTexts(), selected: checked.indexOf(true) };
};

test("saat düzelir; saatler gün başlangıcından sonraysa ya da boşsa gün sorulmaz", async () => {
  // Akşam yemeği ertesi sabah girilmiş: saat yazılır, kayıt yerinde kalır.
  await open("Kabak çekirdeği");
  expect(await dayQuestion()).toBeNull();
  for (const time of ["04:00", "", "21:30"]) {
    await field("Saat").fill(time);
    expect(await dayQuestion(), time).toBeNull();
  }
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ eaten_at: "2026-12-19T21:30:00+03:00" });
  expect(Date.parse((await saved(seeds))?.eaten_at ?? "")).toBe(Date.parse("2026-12-19T18:30:00Z"));
});

test("gece saatinde kuralın günü seçili sorulur; dokunulmazsa önceki güne yazılır, saat boşalınca gün yazılan gündür", async () => {
  await open("Kabak çekirdeği");
  await field("Saat").fill("03:59");
  expect(await dayQuestion()).toEqual({ days: ["18 Aralık", "19 Aralık"], selected: 0 });
  // Gün değişince sorulan günler de değişir.
  await field("Gün").fill("2026-12-18");
  expect(await dayQuestion()).toEqual({ days: ["17 Aralık", "18 Aralık"], selected: 0 });
  await field("Gün").fill("2026-12-19");
  await field("Saat").fill("01:30");
  await save();
  // Bildirim kaydın nerede olduğunu söyler.
  expect(await entry("Kabak çekirdeği").count()).toBe(0);
  await page.getByRole("status").getByRole("link", { name: "18 Aralık Cuma" }).click();
  await page.getByRole("heading", { name: "Dün", level: 1, exact: true }).waitFor();
  expect((await saved(seeds))?.day).toBe("2026-12-18");

  // Formdaki tarih yenen takvim günüdür (19), kaydın günü değil (18).
  await open("Kabak çekirdeği");
  expect(await field("Gün").inputValue()).toBe("2026-12-19");
  expect(await field("Saat").inputValue()).toBe("01:30");
  await field("Saat").fill("");
  await save();
  expect(await saved(seeds)).toMatchObject({ day: "2026-12-19", eaten_at: null });
});

test("03:30'da yenen klavyeyle bugüne alınır: saat kalır, yemek bugünün toplamına girer; saat düzelince gün kalır", async () => {
  await claude.addEntries(freeEntry({ name: "Gece yemeği", eaten_at: "2026-12-19T03:30:00+03:00", nutrients: { energy: 400 } }));
  await page.goto(`${site.appUrl}/app?day=2026-12-18`);
  await open("Gece yemeği");
  expect(await dayQuestion()).toEqual({ days: ["18 Aralık", "19 Aralık"], selected: 0 });
  // Saat kutusundan sonraki durak sorunun seçili seçeneğidir; ok tuşu ötekini seçer.
  await dialog().getByRole("radio", { name: "18 Aralık" }).focus();
  await page.keyboard.press("ArrowRight");
  expect(await dayQuestion()).toMatchObject({ selected: 1 });
  let sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ day: "2026-12-19" });
  const night = async () => (await listEntries(claude.me, { query: "Gece yemeği" })).entries[0]!;
  expect(await night()).toMatchObject({ day: "2026-12-19", eaten_at: "2026-12-19T03:30:00+03:00" });

  await page.goto(`${site.appUrl}/app`);
  await entry("Gece yemeği").waitFor();
  expect(await headline()).toContain("1.154");
  await open("Gece yemeği");
  expect(await field("Saat").inputValue()).toBe("03:30");
  expect(await dayQuestion()).toEqual({ days: ["18 Aralık", "19 Aralık"], selected: 1 });
  await field("Saat").fill("03:40");
  expect(await dayQuestion()).toMatchObject({ selected: 1 });
  sent = page.waitForRequest((request) => request.method() === "PATCH");
  await save();
  expect((await sent).postDataJSON()).toEqual({ eaten_at: "2026-12-19T03:40:00+03:00", day: "2026-12-19" });
  expect((await night()).day).toBe("2026-12-19");

  // Seçim yapılıp vazgeçilirse gönderilecek bir şey kalmaz.
  const writes: string[] = [];
  page.on("request", (request) => request.method() !== "GET" && writes.push(request.method()));
  await open("Gece yemeği");
  await dialog().getByText("18 Aralık", { exact: true }).click();
  await dialog().getByText("19 Aralık", { exact: true }).click();
  await save();
  expect(writes).toEqual([]);
});

test("gün seçildikten sonra tarih değişirse soru baştan sorulur; geçmeyen gün, kutusunun altında söylenir", async () => {
  await open("Kabak çekirdeği");
  await field("Saat").fill("03:30");
  await dialog().getByText("19 Aralık", { exact: true }).click();
  await field("Gün").fill("2026-12-18");
  expect(await dayQuestion()).toEqual({ days: ["17 Aralık", "18 Aralık"], selected: 0 });

  await field("Gün").fill("2099-12-18");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByText(/^1 Ocak 2000 ile .* arasında bir gün seç\.$/).waitFor();
  expect(await field("Gün").getAttribute("aria-invalid")).toBe("true");
  expect((await saved(seeds))?.day).toBe("2026-12-19");
  await dialog().getByRole("button", { name: "Kapat" }).click();
});

test("gün sorusu çıkınca ne pencere ne saat kutusu yerinden oynar, 360 px'te yatay taşmaz", async () => {
  const phone = page.viewportSize()!;
  for (const size of [{ width: 360, height: 780 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 768, height: 1024 }]) {
    await page.setViewportSize(size);
    for (const name of ["Kabak çekirdeği", "Mercimek çorbası"]) {
      await open(name);
      await field("Saat").scrollIntoViewIfNeeded();
      // Açılırken alttan kayar; durması beklenir.
      await dialog().evaluate((element) => Promise.all(element.getAnimations().map((animation: { finished: Promise<unknown> }) => animation.finished)));
      const places = async () => [(await field("Saat").boundingBox())?.y, (await dialog().boundingBox())?.y];
      const before = await places();
      await field("Saat").fill("03:30");
      expect(await dayQuestion()).not.toBeNull();
      expect(await places(), `${name}, ${size.width} px`).toEqual(before);
      expect(await dialog().evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      for (const option of await dialog().getByRole("group", { name: "Hangi güne yazılsın?" }).locator("label").all()) {
        expect((await option.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      }
      await dialog().getByRole("button", { name: "Kapat" }).click();
    }
  }
  await page.setViewportSize(phone);
});

test("tahmin işareti konur ve kalkar, kaynağın izin verdiğinden fazla güven yazılmaz", async () => {
  await open("Mercimek çorbası");
  await field("Değerler tahmin").check();
  await save();
  expect(await entry("Mercimek çorbası").textContent()).toContain("tahmin");
  await open("Mercimek çorbası");
  await field("Değerler tahmin").uncheck();
  await save();
  expect((await saved(soup))?.confidence).toBe("medium");
});

test("düzeltmede 1.250 sorulur, sunucuya gitmez", async () => {
  await open("Kabak çekirdeği");
  const before = (await saved(seeds))?.grams;
  await field("Gram").fill("1.250");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByText(/1\.250 iki türlü okunabilir: 1250 ya da 1,25/).waitFor();
  expect((await saved(seeds))?.grams).toBe(before);
  await dialog().getByRole("button", { name: "Kapat" }).click();
});

test("reddedilen düzeltme açık kalır; değişiklik yoksa istek gitmez", async () => {
  await open("Kabak çekirdeği");
  await field("Gram").fill("");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByText("Boş bırakılamaz.", { exact: true }).waitFor();
  expect(await field("Gram").getAttribute("aria-invalid")).toBe("true");
  await field("Gram").fill("100");
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.method()));
  await save();
  expect(requests).toEqual([]);

  // Kayıt bu sırada Claude tarafından silindiyse form ne olduğunu söyler.
  await open("Kabak çekirdeği");
  await claude.me.db.$client.query("update entries set deleted_at = '2026-12-19T12:00:00.000Z' where id = $1", [seeds]);
  await field("Gram").fill("60");
  await dialog().getByRole("button", { name: "Kaydet" }).click();
  await dialog().getByRole("alert").getByText("Bu kayıt silinmiş; düzeltmek için önce geri getir.", { exact: true }).waitFor();
  expect(await field("Gram").inputValue()).toBe("60");
});

test("silinen kayıt listeden ve toplamdan düşer, geri al onu geri getirir", async () => {
  await open("Kabak çekirdeği");
  await dialog().getByRole("button", { name: "Kaydı sil" }).click();
  await page.getByText("Silindi: Kabak çekirdeği").waitFor();
  expect(await dialog().count()).toBe(0);
  expect(await entry("Kabak çekirdeği").count()).toBe(0);
  expect(await headline()).toContain("180");
  expect((await saved(seeds))?.deleted_at).not.toBeNull();
  // Bildirimin iki düğmesi de başparmakla rahat dokunulur boyda.
  for (const name of ["Geri al", "Kapat"]) {
    expect((await page.getByRole("status").getByRole("button", { name }).boundingBox())?.height).toBeGreaterThanOrEqual(48);
  }

  // Geri alma başarısız olursa düğme durur, aynı istek yinelenir.
  await page.route("**/restore", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Geri al" }).click();
  await page.getByRole("status").getByText("Sunucuya ulaşılamadı.").waitFor();
  await page.getByRole("button", { name: "Geri al" }).click();
  await entry("Kabak çekirdeği").waitFor();
  expect(await headline()).toContain("754");
  expect(await page.getByRole("button", { name: "Geri al" }).count()).toBe(0);
  expect((await saved(seeds))?.deleted_at).toBeNull();
  expect(reads).toEqual([]);
  expect((await listChanges(claude.me)).changes.slice(0, 2)).toMatchObject([
    { actor: "manual", action: "restore" },
    { actor: "manual", action: "delete" },
  ]);
});

test("aynı kayıt yeniden silinip yeniden geri alınabilir", async () => {
  for (const _round of [1, 2]) {
    await open("Kabak çekirdeği");
    await dialog().getByRole("button", { name: "Kaydı sil" }).click();
    await page.getByRole("button", { name: "Geri al" }).click();
    await page.getByText("Geri alındı: Kabak çekirdeği").waitFor();
    await entry("Kabak çekirdeği").waitFor();
    expect((await saved(seeds))?.deleted_at).toBeNull();
  }
});

test("günün tek kaydı silinince sayfa boş güne döner, geri al yine çalışır", async () => {
  for (const name of ["Kabak çekirdeği", "Mercimek çorbası"]) {
    await open(name);
    await dialog().getByRole("button", { name: "Kaydı sil" }).click();
    await page.getByText(`Silindi: ${name}`).waitFor();
  }
  await page.getByText("Bu günde kayıt yok.").waitFor();
  await page.getByRole("button", { name: "Geri al" }).click();
  await entry("Mercimek çorbası").waitFor();
});

test("düzeltmede betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
