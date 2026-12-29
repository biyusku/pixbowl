import { describe, expect, test } from "vitest";
import { addUser, openTestUser } from "../database.ts";
import { CAPACITY } from "../../src/server/services/capacity.ts";
import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import type { Problem, Warning } from "../../src/server/services/errors.ts";
import { listNutrients } from "../../src/server/services/nutrients.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { deleteWater, logWater, restoreWater } from "../../src/server/services/water.ts";
import { generalProblemText, problemText, warningText } from "../../src/web/messages.ts";
import { errorOf, freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { saveFood } from "../foods.ts";

// Sitenin formlarının servisten alabileceği her sorun, gerçekten servise yaptırılarak üretilir; site
// iletisi bunlardan çevrilir. Servisin bir metni değişirse burası genel cümleye düştüğünü yakalar.

const claude = { actor: "claude" as const };
const manual = { actor: "manual" as const };
const me = await openTestUser();
await saveFood(me, claude, PUMPKIN_SEEDS);
await saveFood(me, claude, { ...PUMPKIN_SEEDS, name: "Muz", aliases: [], edible_ratio: null });
await saveFood(me, claude, { ...PUMPKIN_SEEDS, name: "Üzüm", aliases: [], default_portion_g: null });
const [free, fromLibrary, removed] = (await createEntries(me, claude, {
  entries: [freeEntry(), libraryEntry(), freeEntry({ name: "Silinen" })],
})).entries.map(({ id }) => id);
await deleteEntry(me, claude, { id: removed! });
await createEntries(me, { ...manual, client_request_id: "aynı-kimlik" }, { entries: [freeEntry()] });

const [glass, spilled] = (await logWater(me, claude, { drinks: [{ amount_ml: 250 }, { amount_ml: 200 }] })).added.map(({ id }) => id);
await deleteWater(me, claude, { id: spilled! });

const full = await addUser(me.db, "dolu");
await me.db.$client.query(
  "insert into foods (user_id, name, aliases, source, verified) select $1, 'Dolgu', '[]', 'label', false from generate_series(1, $2::int)",
  [full.userId, CAPACITY.foods],
);

const nutrients = await listNutrients(me.db);
const add = (entry: object) => () => createEntries(me, manual, { entries: [entry as never] });
const change = (patch: object) => () => updateEntry(me, manual, { id: free!, ...patch } as never);

const target = (values: object) => () =>
  setTargets(me, manual, { targets: [{ nutrient_key: "iron", amount: 10, type: "min", valid_from: "2026-12-19", ...values } as never] });
const profile = (patch: object) => () => updateProfile(me, manual, patch as never);

const water = (drink: object) => () => logWater(me, manual, { drinks: [{ amount_ml: 250, ...drink } as never] });

const CASES: [string, () => unknown][] = [
  ["boş ad", add(freeEntry({ name: "  " }))],
  ["çok uzun ad", add(freeEntry({ name: "a".repeat(201) }))],
  ["çok uzun miktar", add(freeEntry({ quantity_text: "a".repeat(201) }))],
  ["negatif kalori", add(freeEntry({ nutrients: { energy: -1 } }))],
  ["sayı olmayan besin", add(freeEntry({ nutrients: { protein: "çok" } }))],
  ["çok büyük besin", add(freeEntry({ nutrients: { iron: 2_000_000 } }))],
  ["bilinmeyen besin", add(freeEntry({ nutrients: { unobtainium: 1 } }))],
  ["eski sayfadan gelen su", add(freeEntry({ nutrients: { energy: 1, water: 200 } }))],
  ["boş gram", add(libraryEntry({ grams: "" }))],
  ["gram yazılmamış", add(libraryEntry({ grams: undefined }))],
  ["porsiyon yazılmamış", add(libraryEntry({ grams: undefined, portions: undefined }))],
  ["sıfır porsiyon", add(libraryEntry({ grams: undefined, portions: 0 }))],
  ["olamayacak kadar çok porsiyon", add(libraryEntry({ grams: undefined, portions: 900_000 }))],
  ["porsiyonu kalkmış yiyecek", add(libraryEntry({ food_id: 3, grams: undefined, portions: 1 }))],
  ["ad yazılmamış", add(freeEntry({ name: undefined }))],
  ["hiç besin yazılmamış", add(freeEntry({ nutrients: {} }))],
  ["değişen alan yok", () => updateEntry(me, manual, { id: free! })],
  ["sıfır gram", add(libraryEntry({ grams: 0 }))],
  ["belirsiz gram", add(libraryEntry({ grams: "1.250" }))],
  ["çok büyük gram", add(libraryEntry({ grams: 2_000_000 }))],
  ["hesaplanan değer çok büyük", add(libraryEntry({ grams: 500_000 }))],
  ["kabuk oranı olmayan yiyecek", add(libraryEntry({ food_id: 2, grams_basis: "with_shell" }))],
  ["kütüphanede olmayan yiyecek", add(libraryEntry({ food_id: 99 }))],
  ["hesabı dolu", () => saveFood(full, manual, PUMPKIN_SEEDS)],
  ["öğün seçilmemiş", add(freeEntry({ meal: undefined }))],
  ["olmayan öğün", add(freeEntry({ meal: "brunch" }))],
  ["gerçek olmayan gün", add(freeEntry({ eaten_at: "2026-02-30" }))],
  ["yıl yanlış yazılmış", add(freeEntry({ eaten_at: "2206-01-01" }))],
  ["boş gün", change({ eaten_at: "" })],
  ["yendiği günden uzak gün", add(freeEntry({ eaten_at: "2026-12-19T03:30:00+03:00", day: "2026-12-21" }))],
  ["saatsiz kayda ikinci bir gün", add(freeEntry({ eaten_at: "2026-12-19", day: "2026-12-18" }))],
  ["yılı yanlış yazılmış seçili gün", add(freeEntry({ eaten_at: "2026-12-19", day: "2206-12-19" }))],
  ["düzeltmede boş gram", () => updateEntry(me, manual, { id: fromLibrary!, grams: "" as never })],
  ["serbest kayıtta kabuk", change({ grams_basis: "with_shell" })],
  ["düzeltmede boş ad", change({ name: "" })],
  ["silinmiş kaydı düzeltmek", () => updateEntry(me, manual, { id: removed!, meal: "dinner" })],
  ["olmayan kayıt", () => updateEntry(me, manual, { id: 999, meal: "dinner" })],
  ["silinmemiş kaydı geri getirmek", () => restoreEntry(me, manual, { id: free! })],
  ["silinmiş kaydı yeniden silmek", () => deleteEntry(me, manual, { id: removed! })],
  ["istek kimliği başka içerikle", () =>
    createEntries(me, { ...manual, client_request_id: "aynı-kimlik" }, { entries: [freeEntry({ name: "Başka" })] })],
  ["miktarı boş su", water({ amount_ml: "" })],
  ["miktarı yazılmamış su", water({ amount_ml: undefined })],
  ["küsuratlı su", water({ amount_ml: 0.25 })],
  ["çok büyük su", water({ amount_ml: 5001 })],
  ["miktarı belirsiz su", water({ amount_ml: "1.250" })],
  ["yılı yanlış yazılmış su", water({ drunk_at: "2206-01-01" })],
  ["içildiği günden uzak su", water({ drunk_at: "2026-12-19T03:30:00+03:00", day: "2026-12-21" })],
  ["saatsiz suya ikinci bir gün", water({ drunk_at: "2026-12-19", day: "2026-12-18" })],
  ["olmayan su", () => deleteWater(me, manual, { id: 999 })],
  ["silinmiş suyu yeniden silmek", () => deleteWater(me, manual, { id: spilled! })],
  ["silinmemiş suyu geri getirmek", () => restoreWater(me, manual, { id: glass! })],
  ["boş hedef miktarı", target({ amount: "" })],
  ["sıfır hedef", target({ amount: 0 })],
  ["olmayacak kadar büyük hedef", target({ amount: 2_000_000 })],
  ["türü seçilmemiş hedef", target({ type: "" })],
  ["başlangıcı boş hedef", target({ valid_from: "" })],
  ["çok eski başlangıç", target({ valid_from: "1999-12-31" })],
  ["doğum yılı ileride", profile({ birth_year: 2200 })],
  ["doğum yılı sayı değil", profile({ birth_year: "bin" })],
  ["boy metreyle", profile({ height_cm: 1.78 })],
  ["kilo çok büyük", profile({ weight_kg: 900 })],
  ["olmayan saat dilimi", profile({ time_zone: "Ay/Deniz" })],
  ["boş gün başlangıcı", profile({ day_start: "" })],
];

/** Kullanıcıya görünmemesi gerekenler: kayıt sırası, gelen değer, null ve koddaki alan adları. */
const CODE_WORDS = [
  "name", "grams", "portions", "grams_basis", "default_portion_g", "meal", "eaten_at", "drunk_at", "amount_ml", "drinks", "remove", "day", "quantity_text", "food_id", "nutrients", "note",
  "confidence", "source", "client_request_id", "edible_ratio", "eaten", "with_shell", "id", "true", "false",
  "amount", "type", "valid_from", "birth_year", "height_cm", "weight_kg", "time_zone", "day_start", "iana", "min", "max", "around",
  "breakfast", "lunch", "dinner", "snack", "supplement",
  // Adıyla aynı yazılan anahtar ("protein") da Türkçe addır, yasak değildir.
  ...nutrients.map(({ key }) => key).filter((key) => !nutrients.some(({ name }) => name.toLocaleLowerCase("tr") === key)),
];

function leaks(text: string): string[] {
  const words = text.toLocaleLowerCase("tr").split(/[^\p{L}\p{N}_]+/u);
  return [
    ...(/\d+\. kayıt/.test(text) ? ["kayıt sırası"] : []),
    ...(/gelen:/.test(text) ? ["gelen:"] : []),
    ...(/\bnull\b/i.test(text) ? ["null"] : []),
    ...CODE_WORDS.filter((word) => words.includes(word)),
  ];
}

const problems: [string, Problem][] = [];
for (const [name, run] of CASES) {
  for (const problem of (await errorOf(run)).problems) problems.push([name, problem]);
}

describe("form iletileri insan içindir", () => {

  test("her durum en az bir sorun üretir", () => {
    expect(new Set(problems.map(([name]) => name)).size).toBe(CASES.length);
  });

  test.each(problems)("%s: kutudaki ve formun başındaki iletide makine dili yok", (_name, problem) => {
    for (const text of [problemText(problem), generalProblemText(problem, nutrients)]) {
      expect(leaks(text), text).toEqual([]);
    }
  });

  test.each(problems)("%s: ileti tanınmış sorundan gelir, genel cümleye düşmez", (_name, problem) => {
    expect(problemText(problem), problem.expected).not.toBe("Bu değer kabul edilmedi.");
  });

  test("boş kutu ile yanlış değer ayrı söylenir; kutusu olmayan sorun alanın adını taşır", async () => {
    const [blank] = (await errorOf(add(freeEntry({ name: "" })))).problems;
    const [long] = (await errorOf(add(freeEntry({ name: "a".repeat(201) })))).problems;
    expect(problemText(blank!)).toBe("Boş bırakılamaz.");
    expect(problemText(long!)).toBe("En çok 200 karakter olabilir.");
    const [day] = (await errorOf(add(freeEntry({ eaten_at: "2206-01-01" })))).problems;
    expect(generalProblemText(day!, nutrients)).toMatch(/^Gün: 1 Ocak 2000 ile .* arasında bir gün seç\.$/);
    const [iron] = (await errorOf(add(freeEntry({ nutrients: { iron: -1 } })))).problems;
    expect(generalProblemText(iron!, nutrients)).toBe("Demir: Sıfır ya da daha büyük bir sayı yaz; bilmiyorsan boş bırak.");
  });
});

const created = await createEntries(me, manual, {
  entries: [
    freeEntry({ nutrients: { energy: 3500 } }),
    freeEntry({ nutrients: { iron: 3200 } }),
    freeEntry({ eaten_at: "2026-12-25" }),
    freeEntry({ eaten_at: "2026-01-05" }),
  ],
});
const warnings: Warning[] = [...created.warnings, ...(await updateEntry(me, manual, { id: free!, grams: 250 })).warnings];

describe("bildirimdeki uyarılar insan içindir", () => {
  test("beş uyarı türü de üretildi", () => {
    expect(new Set(warnings.map(({ code }) => code))).toEqual(
      new Set(["high_energy", "unusual_amount", "future_day", "old_day", "nutrients_unchanged"]),
    );
  });

  test.each(warnings.map((warning) => [warning.code, warning] as const))("%s", (_code, warning) => {
    const text = warningText(warning, nutrients);
    expect(leaks(text), text).toEqual([]);
  });

  test("olağan dışı miktar besinin adıyla ve birimiyle söylenir", () => {
    const unusual = warnings.find(({ code }) => code === "unusual_amount")!;
    expect(warningText(unusual, nutrients)).toBe("Olağan dışı miktar: Demir 3.200 mg. Birimi doğru mu?");
  });
});
