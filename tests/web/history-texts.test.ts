import { beforeEach, describe, expect, test } from "vitest";
import { ASSISTANTS } from "../../src/server/assistants.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { openTestUser } from "../database.ts";
import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { deleteFood, restoreFood } from "../../src/server/services/food-writes.ts";
import { getHistory } from "../../src/server/services/history.ts";
import { listNutrients } from "../../src/server/services/nutrients.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { deleteWater, logWater, restoreWater } from "../../src/server/services/water.ts";
import { ASSISTANTS as SITE_ASSISTANTS } from "../../src/web/assistants.ts";
import { fieldName, iconOf, sentenceOf, titleOf, valueText, whoAndWhen } from "../../src/web/history/texts.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { saveFood } from "../foods.ts";

// Geçmiş'in cümleleri (docs/parca-4d.md, ölçüt 1 ve 4): değişikliği gerçek servis yazar, cümle sunucunun yanıtından çıkar.

const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const claude = { actor: "claude" as const, now: NOW };
const chatgpt = { actor: "chatgpt" as const, now: NOW };
const sen = { actor: "manual" as const, now: NOW };
type Who = typeof claude | typeof chatgpt | typeof sen;

let me: UserDb;
beforeEach(async () => {
  me = await openTestUser();
});
const latest = async () => (await getHistory(me, { limit: 1 }, NOW)).changes[0]!;
/** Son değişikliğin satırı: simgesi, başlığı ve cümlesi. */
const line = async () => [iconOf(await latest()), titleOf(await latest()), sentenceOf(await latest(), await listNutrients(me.db), TODAY)];
const sentence = async () => (await line())[2];
const target = (who: Who, amount: number | null, valid_from = TODAY, type: "min" | "max" | "around" = "max") =>
  setTargets(me, who, { targets: [{ nutrient_key: "sodium", amount, type, valid_from }] });
const edit = (patch: Omit<Parameters<typeof updateEntry>[2], "id">) => updateEntry(me, sen, { id: 1, ...patch });

test("kayıt: ekleme, düzeltme, silme, geri getirme", async () => {
  await saveFood(me, claude, PUMPKIN_SEEDS);
  await createEntries(me, claude, { entries: [libraryEntry({ meal: "lunch", grams: 200 })] });
  expect(await line()).toEqual(["add", "Kabak çekirdeği", "Claude ekledi: öğle, 200 g"]);
  await edit({ grams: 250 });
  expect(await line()).toEqual(["edit", "Kabak çekirdeği", "Sen düzelttin: 200 g yerine 250 g"]);
  await deleteEntry(me, sen, { id: 1 });
  expect(await line()).toEqual(["remove", "Kabak çekirdeği", "Sen sildin"]);
  await restoreEntry(me, claude, { id: 1 });
  expect(await line()).toEqual(["back", "Kabak çekirdeği", "Claude geri getirdi"]);
  expect(whoAndWhen(await latest(), TODAY)).toBe("Claude geri getirdi, bugün 20:30");
  expect(whoAndWhen(await latest(), "2026-12-20")).toBe("Claude geri getirdi, dün 20:30");
  expect(whoAndWhen(await latest(), "2026-12-25")).toBe("Claude geri getirdi, 19 Aralık 20:30");
});

test("ChatGPT'nin yaptığı onun adıyla, Claude'un yaptığı kendi adıyla yazar", async () => {
  await logWater(me, chatgpt, { drinks: [{ amount_ml: 250 }] });
  expect(await sentence()).toBe("ChatGPT ekledi");
  await target(chatgpt, 2300);
  expect(await sentence()).toBe("ChatGPT koydu: en çok 2.300 mg");
  await target(claude, 2000);
  expect(await sentence()).toBe("Claude değiştirdi: en çok 2.300 mg yerine en çok 2.000 mg");
  // Sitenin adları sunucunun listesiyle aynıdır.
  expect(Object.entries(SITE_ASSISTANTS).map(([key, { name }]) => [key, name])).toEqual(ASSISTANTS.map(({ key, name }) => [key, name]));
});

test("su: miktarı başlıktadır; ekleyen, silen ve geri getiren yazar", async () => {
  await logWater(me, sen, { drinks: [{ amount_ml: 250 }] });
  expect(await line()).toEqual(["add", "Su, 250 ml", "Sen ekledin"]);
  await deleteWater(me, sen, { id: 1 });
  expect(await line()).toEqual(["remove", "Su, 250 ml", "Sen sildin"]);
  await restoreWater(me, claude, { id: 1 });
  expect(await line()).toEqual(["back", "Su, 250 ml", "Claude geri getirdi"]);
  await logWater(me, claude, { drinks: [{ amount_ml: 1500 }] });
  expect(await line()).toEqual(["add", "Su, 1.500 ml", "Claude ekledi"]);
});

test("yiyecek: ekleme ve düzeltme; bilinmeyen değer 0 değil bilinmiyor", async () => {
  await saveFood(me, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 120 } });
  expect(await line()).toEqual(["add", "Kabak çekirdeği", "Claude yiyeceklerine ekledi"]);
  await saveFood(me, claude, { id: 1, nutrients_per_100g: { energy: 130, protein: 5 } });
  expect(await line()).toEqual(["edit", "Kabak çekirdeği", "Claude düzeltti: kalori 120 kcal yerine 130 kcal"]);
  await saveFood(me, sen, { id: 1, nutrients_per_100g: { vitamin_b12: 0, protein: 5 } });
  expect(await sentence()).toBe("Sen düzelttin: B12 0 mcg");
  await saveFood(me, sen, { id: 1, nutrients_per_100g: { energy: null } });
  expect(await sentence()).toBe("Sen düzelttin: kalori 130 kcal yerine bilinmiyor");
  await saveFood(me, sen, { id: 1, default_portion_g: 45 });
  expect(await sentence()).toBe("Sen düzelttin: porsiyon 30 g yerine 45 g");
  await deleteFood(me, sen, { id: 1 });
  expect(await line()).toEqual(["remove", "Kabak çekirdeği", "Sen yiyeceklerinden çıkardın"]);
  await restoreFood(me, claude, { id: 1 });
  expect(await line()).toEqual(["back", "Kabak çekirdeği", "Claude geri getirdi"]);
});

test("hedef: konan, aynı günün düzeltileni, kaldırılan ve ileri tarihli", async () => {
  await target(claude, 2300, "2026-12-01");
  expect(await line()).toEqual(["edit", "Sodyum hedefi", "Claude koydu: en çok 2.300 mg, 1 Aralık’tan başlayarak"]);
  // Yeni günün satırında önceki hedef yoktur: "2.300 yerine" yazmaz.
  await target(sen, 2300);
  expect(await sentence()).toBe("Sen koydun: en çok 2.300 mg");
  await target(sen, 2000);
  expect(await line()).toEqual(["edit", "Sodyum hedefi", "Sen değiştirdin: en çok 2.300 mg yerine en çok 2.000 mg"]);
  await target(sen, 2000, TODAY, "min");
  expect(await sentence()).toBe("Sen değiştirdin: en çok 2.000 mg yerine en az 2.000 mg");
  await target(sen, null);
  expect(await line()).toEqual(["remove", "Sodyum hedefi", "Sen kaldırdın"]);
  // Aynı gün kaldırılmış hedef yeniden konunca "yerine" diyecek bir şey yoktur.
  await target(sen, 1800);
  expect(await sentence()).toBe("Sen koydun: en çok 1.800 mg");
  await target(claude, 1500, "2027-01-04");
  expect(await sentence()).toBe("Claude koydu: en çok 1.500 mg, 4 Ocak 2027 gününden başlayarak");
  await target(claude, null, "2026-12-25");
  expect(await sentence()).toBe("Claude kaldırdı: 25 Aralık’tan başlayarak");
});

test("profil: değişen alan adıyla ve birimiyle", async () => {
  await updateProfile(me, claude, { weight_kg: 78 });
  expect(await line()).toEqual(["edit", "Profil", "Claude değiştirdi: kilo 78 kg"]);
  await updateProfile(me, sen, { weight_kg: 76, birth_year: 1990 });
  expect(await sentence()).toBe("Sen değiştirdin: kilo 78 kg yerine 76 kg");
  await updateProfile(me, sen, { birth_year: 1991 });
  expect(await sentence()).toBe("Sen değiştirdin: doğum yılı 1990 yerine 1991");
  await updateProfile(me, sen, { goal: "maintain" });
  await updateProfile(me, sen, { goal: "lose" });
  expect(await sentence()).toBe("Sen değiştirdin: amaç kiloyu korumak yerine kilo vermek");
  await updateProfile(me, sen, { time_zone: "Europe/Berlin" });
  expect(await sentence()).toBe("Sen değiştirdin: saat dilimi Europe/Istanbul yerine Europe/Berlin");
});

describe("birden çok alan değişince satır en anlamlısını söyler", () => {
  const start = () => createEntries(me, claude, { entries: [freeEntry({ grams: 100, eaten_at: "2026-12-19T13:00:00+03:00" })] });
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
  ])("%j", async (patch, expected) => {
    await start();
    await edit(patch);
    expect(await sentence()).toBe(`Sen düzelttin: ${expected}`);
  });

  test("ilk kez yazılan gram adıyla söylenir, öncesi söylenmez", async () => {
    await createEntries(me, claude, { entries: [freeEntry()] });
    await edit({ grams: 200 });
    expect(await sentence()).toBe("Sen düzelttin: miktar 200 g");
  });

  test("görünen fark yoksa cümle fark uydurmaz", async () => {
    await start();
    await edit({ nutrients: { energy: 180.2 } });
    expect(await sentence()).toBe("Sen düzelttin");
  });

  test("gramı olmayan kayıtta miktar yazısı söylenir", async () => {
    await createEntries(me, sen, { entries: [freeEntry({ meal: "supplement", quantity_text: "2 tablet" })] });
    expect(await sentence()).toBe("Sen ekledin: takviye, 2 tablet");
  });
});

test("pencerede her alanın Türkçe adı ve değeri vardır; koddaki ad ya da seçenek görünmez", async () => {
  await saveFood(me, claude, PUMPKIN_SEEDS);
  await createEntries(me, claude, { entries: [libraryEntry({ grams_basis: "with_shell", eaten_at: "2026-12-19T13:00:00+03:00", quantity_text: "1 avuç", note: "x" })] });
  await target(sen, 2000);
  await updateProfile(me, sen, { weight_kg: 76, height_cm: 180, birth_year: 1990, sex: "male", activity_level: "light", goal: "gain", day_start: "05:00", time_zone: "Asia/Tokyo" });
  const nutrients = await listNutrients(me.db);
  const shown = (await getHistory(me, {}, NOW)).changes.flatMap(({ changed, values, subject: { unit } }) =>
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
