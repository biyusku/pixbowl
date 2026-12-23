import type { Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { listEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { getTargets } from "../../src/server/services/targets.ts";
import { ACTIVITY, GOAL } from "../../src/server/services/profile-options.ts";
import { asClaude } from "./sample.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// Profil penceresi (docs/parca-4c.md, "Hedefler ve profil sayfası"; ölçüt 7, 9, 10).

let site: Site;
let page: Page;
let claude: ReturnType<typeof asClaude>;

const NOW = new Date("2026-12-19T17:30:00Z");
const EMPTY = { birth_year: null, sex: null, height_cm: null, weight_kg: null, activity_level: null, goal: null, time_zone: "Europe/Istanbul", day_start: "04:00" };

const dialog = () => page.getByRole("dialog");
const profileRow = () => page.locator("main").getByRole("button", { name: /^Profil / });
const open = async () => {
  await page.goto(`${site.appUrl}/hedefler`);
  await profileRow().waitFor();
};
const save = () => dialog().getByRole("button", { name: "Kaydet" }).click();
const closed = () => dialog().waitFor({ state: "detached" });

beforeAll(async () => {
  site = await openSite();
  page = site.page;
  await site.start({ clock: NOW.toISOString() });
  claude = asClaude(site.databaseUrl);
});

afterAll(async () => {
  await claude?.close();
  await site?.close();
});

beforeEach(async () => {
  await updateProfile(claude.db, { actor: "claude" }, EMPTY);
});

test("boş profil boş olduğunu ve öneri için neyin eksik olduğunu söyler; doldurulunca yazılır, hedefler değişmez", async () => {
  const targets = await getTargets(claude.db, {}, NOW);
  await open();
  expect(await profileRow().textContent()).toBe("Profilboy ve kilo yazılmadı");
  await profileRow().click();
  const text = await dialog().innerText();
  expect(text).toContain("Öneri için eksik: doğum yılı, cinsiyet, boy, kilo, hareket, amaç.");
  expect(text).toContain("eski kayıtların günü değişmez");
  expect(text.match(/\(seçilmedi\)/g)).toHaveLength(3);
  for (const label of ["Doğum yılı", "Boy", "Kilo"]) {
    const field = dialog().getByLabel(label, { exact: true });
    expect([await field.inputValue(), await field.getAttribute("placeholder")], label).toEqual(["", "boş"]);
  }
  // Açıklamalar aracın verdiği metnin aynısıdır, tek kaynaktan gelir.
  for (const { name, meaning } of [...Object.values(ACTIVITY), ...Object.values(GOAL)]) {
    expect(await dialog().getByRole("radio", { name: `${name} ${meaning}` }).count(), name).toBe(1);
  }

  await dialog().getByLabel("Doğum yılı").fill("1996");
  await dialog().getByText("Erkek", { exact: true }).click();
  await dialog().getByLabel("Boy", { exact: true }).fill("178");
  await dialog().getByLabel("Kilo", { exact: true }).fill("76,5");
  await dialog().getByText("Az hareketli", { exact: true }).click();
  await dialog().getByText("Kiloyu korumak", { exact: true }).click();
  await save();
  await page.getByRole("status").getByText("Profil kaydedildi; hedeflerin değişmedi.").waitFor();
  expect(await profileRow().textContent()).toBe("Profil178 cm, 76,5 kg");
  expect(await getProfile(claude.db)).toEqual({ ...EMPTY, birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76.5, activity_level: "light", goal: "maintain" });
  expect(await getTargets(claude.db, {}, NOW)).toEqual(targets);
  expect((await listChanges(claude.db, { limit: 1 })).changes[0]).toMatchObject({ actor: "manual", entity: "profile" });
});

test("yalnızca değişen alan gider; boşaltılan kutu alanı siler; değişiklik yoksa yazılmaz", async () => {
  await updateProfile(claude.db, { actor: "claude" }, { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "maintain" });
  await open();
  const bodies: unknown[] = [];
  page.on("request", (request) => request.method() === "PATCH" && bodies.push(request.postDataJSON()));
  await profileRow().click();
  await save();
  await closed();
  expect(bodies).toEqual([]);
  await profileRow().click();
  await dialog().getByLabel("Kilo", { exact: true }).fill("75");
  await dialog().getByLabel("Boy", { exact: true }).fill("");
  await save();
  await closed();
  expect(bodies).toEqual([{ height_cm: null, weight_kg: 75 }]);
  expect(await profileRow().textContent()).toBe("Profil75 kg");
});

test("geçersiz değer kutusunun altında insan diliyle söylenir, hiçbiri yazılmaz, girilenler durur", async () => {
  await open();
  await profileRow().click();
  await dialog().getByLabel("Doğum yılı").fill("96");
  await dialog().getByLabel("Boy", { exact: true }).fill("1,78");
  await dialog().getByLabel("Kilo", { exact: true }).fill("76");
  await save();
  await dialog().getByText("1900 ile bu yıl arasında bir yıl yaz.").waitFor();
  await dialog().getByText("100 ile 250 arasında bir sayı yaz.").waitFor();
  expect(await dialog().getByLabel("Kilo", { exact: true }).inputValue()).toBe("76");
  expect(await getProfile(claude.db)).toEqual(EMPTY);
  // Belirsiz yazım sunucuya gitmeden kendi kutusunda sorulur.
  await dialog().getByLabel("Doğum yılı").fill("1.996");
  const asked = await requestsDuring(page, async () => {
    await save();
    await dialog().getByText(/1\.996 iki türlü okunabilir/).waitFor();
  });
  expect(asked).toEqual([]);
});

test("saat dilimi ve gün başlangıcı değişince eski kaydın günü değişmez, yenisi yeni sınırı kullanır", async () => {
  const late = { eaten_at: "2026-12-19T03:00:00+03:00", meal: "snack", name: "Gece atıştırması", source: "label", confidence: "high", nutrients: { energy: 100 } };
  await claude.addEntries(late as never);
  await open();
  await profileRow().click();
  await dialog().getByLabel("Gün başlangıcı").fill("00:30");
  await dialog().getByLabel("Saat dilimi").selectOption("Europe/Berlin");
  await save();
  await closed();
  expect(await getProfile(claude.db)).toMatchObject({ time_zone: "Europe/Berlin", day_start: "00:30" });
  await claude.addEntries({ ...late, name: "Yeni atıştırma" } as never);
  const days = Object.fromEntries((await listEntries(claude.db)).entries.map(({ name, day }) => [name, day]));
  // Aynı an Berlin'de 01:00'dir ve yeni sınırdan sonradır: yeni kayıt ayın 19'una, eskisi yazıldığı güne.
  expect(days).toEqual({ "Gece atıştırması": "2026-12-18", "Yeni atıştırma": "2026-12-19" });
});

test("profil penceresinde betik ya da içerik güvenliği hatası çıkmadı", () => {
  expect(site.pageErrors).toEqual([]);
});
