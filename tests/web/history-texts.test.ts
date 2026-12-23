import { beforeEach, describe, expect, test } from "vitest";
import { type Db, openDatabase } from "../../src/server/db/client.ts";
import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { getHistory } from "../../src/server/services/history.ts";
import { listNutrients } from "../../src/server/services/nutrients.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { fieldName, iconOf, sentenceOf, titleOf, valueText, whoAndWhen } from "../../src/web/history/texts.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";

// Geçmiş'in cümleleri (docs/parca-4d.md, ölçüt 1 ve 4): değişikliği gerçek servis yazar, cümle sunucunun yanıtından çıkar.

const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const claude = { actor: "claude" as const, now: NOW };
const sen = { actor: "manual" as const, now: NOW };
type Who = typeof claude | typeof sen;

let db: Db;
beforeEach(() => {
  db = openDatabase(":memory:").db;
});
const latest = () => getHistory(db, { limit: 1 }, NOW).changes[0]!;
/** Son değişikliğin satırı: simgesi, başlığı ve cümlesi. */
const line = () => [iconOf(latest()), titleOf(latest()), sentenceOf(latest(), listNutrients(db), TODAY)];
const sentence = () => line()[2];
const target = (who: Who, amount: number | null, valid_from = TODAY, type: "min" | "max" | "around" = "max") =>
  setTargets(db, who, { targets: [{ nutrient_key: "sodium", amount, type, valid_from }] });
const edit = (patch: Omit<Parameters<typeof updateEntry>[2], "id">) => updateEntry(db, sen, { id: 1, ...patch });

test("kayıt: ekleme, düzeltme, silme, geri getirme", () => {
  createFood(db, claude, PUMPKIN_SEEDS);
  createEntries(db, claude, { entries: [libraryEntry({ meal: "lunch", grams: 200 })] });
  expect(line()).toEqual(["add", "Kabak çekirdeği", "Claude ekledi: öğle, 200 g"]);
  edit({ grams: 250 });
  expect(line()).toEqual(["edit", "Kabak çekirdeği", "Sen düzelttin: 200 g yerine 250 g"]);
  deleteEntry(db, sen, { id: 1 });
  expect(line()).toEqual(["remove", "Kabak çekirdeği", "Sen sildin"]);
  restoreEntry(db, claude, { id: 1 });
  expect(line()).toEqual(["back", "Kabak çekirdeği", "Claude geri getirdi"]);
  expect(whoAndWhen(latest(), TODAY)).toBe("Claude geri getirdi, bugün 20:30");
  expect(whoAndWhen(latest(), "2026-12-20")).toBe("Claude geri getirdi, dün 20:30");
  expect(whoAndWhen(latest(), "2026-12-25")).toBe("Claude geri getirdi, 19 Aralık 20:30");
});

test("yiyecek: ekleme ve düzeltme; bilinmeyen değer 0 değil bilinmiyor", () => {
  createFood(db, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 120 } });
  expect(line()).toEqual(["add", "Kabak çekirdeği", "Claude yiyeceklerine ekledi"]);
  updateFood(db, claude, { id: 1, nutrients_per_100g: { energy: 130, protein: 5 } });
  expect(line()).toEqual(["edit", "Kabak çekirdeği", "Claude düzeltti: kalori 120 kcal yerine 130 kcal"]);
  updateFood(db, sen, { id: 1, nutrients_per_100g: { vitamin_b12: 0, protein: 5 } });
  expect(sentence()).toBe("Sen düzelttin: B12 0 mcg");
  updateFood(db, sen, { id: 1, nutrients_per_100g: { energy: null } });
  expect(sentence()).toBe("Sen düzelttin: kalori 130 kcal yerine bilinmiyor");
  updateFood(db, sen, { id: 1, default_portion_g: 45 });
  expect(sentence()).toBe("Sen düzelttin: porsiyon 30 g yerine 45 g");
});

test("hedef: konan, aynı günün düzeltileni, kaldırılan ve ileri tarihli", () => {
  target(claude, 2300, "2026-12-01");
  expect(line()).toEqual(["edit", "Sodyum hedefi", "Claude koydu: en çok 2.300 mg, 1 Aralık’tan başlayarak"]);
  // Yeni günün satırında önceki hedef yoktur: "2.300 yerine" yazmaz.
  target(sen, 2300);
  expect(sentence()).toBe("Sen koydun: en çok 2.300 mg");
  target(sen, 2000);
  expect(line()).toEqual(["edit", "Sodyum hedefi", "Sen değiştirdin: en çok 2.300 mg yerine en çok 2.000 mg"]);
  target(sen, 2000, TODAY, "min");
  expect(sentence()).toBe("Sen değiştirdin: en çok 2.000 mg yerine en az 2.000 mg");
  target(sen, null);
  expect(line()).toEqual(["remove", "Sodyum hedefi", "Sen kaldırdın"]);
  // Aynı gün kaldırılmış hedef yeniden konunca "yerine" diyecek bir şey yoktur.
  target(sen, 1800);
  expect(sentence()).toBe("Sen koydun: en çok 1.800 mg");
  target(claude, 1500, "2027-01-04");
  expect(sentence()).toBe("Claude koydu: en çok 1.500 mg, 4 Ocak 2027 gününden başlayarak");
  target(claude, null, "2026-12-25");
  expect(sentence()).toBe("Claude kaldırdı: 25 Aralık’tan başlayarak");
});

test("profil: değişen alan adıyla ve birimiyle", () => {
  updateProfile(db, claude, { weight_kg: 78 });
  expect(line()).toEqual(["edit", "Profil", "Claude değiştirdi: kilo 78 kg"]);
  updateProfile(db, sen, { weight_kg: 76, birth_year: 1990 });
  expect(sentence()).toBe("Sen değiştirdin: kilo 78 kg yerine 76 kg");
  updateProfile(db, sen, { birth_year: 1991 });
  expect(sentence()).toBe("Sen değiştirdin: doğum yılı 1990 yerine 1991");
  updateProfile(db, sen, { goal: "maintain" });
  updateProfile(db, sen, { goal: "lose" });
  expect(sentence()).toBe("Sen değiştirdin: amaç kiloyu korumak yerine kilo vermek");
  updateProfile(db, sen, { time_zone: "Europe/Berlin" });
  expect(sentence()).toBe("Sen değiştirdin: saat dilimi Europe/Istanbul yerine Europe/Berlin");
});

describe("birden çok alan değişince satır en anlamlısını söyler", () => {
  const start = () => createEntries(db, claude, { entries: [freeEntry({ grams: 100, eaten_at: "2026-12-19T13:00:00+03:00" })] });
  test.each<[Omit<Parameters<typeof updateEntry>[2], "id">, string]>([
    [{ note: "x", nutrients: { energy: 500 }, meal: "dinner", grams: 120 }, "100 g yerine 120 g"],
    [{ nutrients: { energy: 500 }, meal: "dinner" }, "öğle yerine akşam"],
    [{ eaten_at: "2026-12-18T14:00:00+03:00" }, "19 Aralık yerine 18 Aralık"],
    [{ eaten_at: "2026-12-19T14:00:00+03:00", nutrients: { energy: 1 } }, "saat 13:00 yerine 14:00"],
    [{ eaten_at: "2026-12-19" }, "saat 13:00 yerine bilinmiyor"],
    [{ nutrients: { protein: 12, energy: 500 }, name: "Tarhana" }, "kalori 180 kcal yerine 500 kcal"],
    [{ nutrients: { omega3_epa_dha: 250 } }, "omega-3 (EPA+DHA) 250 mg"],
    [{ name: "Tarhana", note: "x" }, "adını"],
    [{ note: "bol limonlu" }, "notunu"],
    [{ quantity_text: "1 kâse" }, "miktar notunu"],
    [{ confidence: "low" }, "güven düzeyini"],
  ])("%j", (patch, expected) => {
    start();
    edit(patch);
    expect(sentence()).toBe(`Sen düzelttin: ${expected}`);
  });

  test("ilk kez yazılan gram adıyla söylenir, öncesi söylenmez", () => {
    createEntries(db, claude, { entries: [freeEntry()] });
    edit({ grams: 200 });
    expect(sentence()).toBe("Sen düzelttin: miktar 200 g");
  });

  test("görünen fark yoksa cümle fark uydurmaz", () => {
    start();
    edit({ nutrients: { energy: 180.2 } });
    expect(sentence()).toBe("Sen düzelttin");
  });

  test("gramı olmayan kayıtta miktar yazısı söylenir", () => {
    createEntries(db, sen, { entries: [freeEntry({ meal: "supplement", quantity_text: "2 tablet" })] });
    expect(sentence()).toBe("Sen ekledin: takviye, 2 tablet");
  });
});

test("pencerede her alanın Türkçe adı ve değeri vardır; koddaki ad ya da seçenek görünmez", () => {
  createFood(db, claude, PUMPKIN_SEEDS);
  createEntries(db, claude, { entries: [libraryEntry({ grams_basis: "with_shell", eaten_at: "2026-12-19T13:00:00+03:00", quantity_text: "1 avuç", note: "x" })] });
  target(sen, 2000);
  updateProfile(db, sen, { weight_kg: 76, height_cm: 180, birth_year: 1990, sex: "male", activity_level: "light", goal: "gain", day_start: "05:00", time_zone: "Asia/Tokyo" });
  const nutrients = listNutrients(db);
  const shown = getHistory(db, {}, NOW).changes.flatMap(({ changed, values, subject: { unit } }) =>
    [...changed.map(({ field, after }) => ({ field, value: after })), ...values].map(({ field, value }) => ({
      field,
      name: fieldName(field, nutrients),
      text: valueText(field, value, { nutrients, today: TODAY, unit }),
    })),
  );
  expect(shown.length).toBeGreaterThan(30);
  for (const { field, name, text } of shown) {
    expect(name, field).not.toBe(field);
    expect(name + text, field).not.toMatch(/_|null|undefined|\[object|\b(true|false|weighed|high|male|light|gain|snack)\b/);
  }
  expect(shown).toContainEqual({ field: "target", name: "Hedef", text: "En çok 2.000 mg" });
  expect(shown).toContainEqual({ field: "birth_year", name: "Doğum yılı", text: "1990" });
  expect(shown).toContainEqual({ field: "edible_grams", name: "Yenen", text: "56 g" });
});
