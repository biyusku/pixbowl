/** Başka bir veritabanında ya da yanlış sütun tipinde hata vermeden değişecek değerler. */
import { expect, test } from "vitest";
import { createEntries, deleteEntry, listEntries, updateEntry } from "../../src/server/services/entries.ts";
import { searchFoods } from "../../src/server/services/foods.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { getTargets, setTargets } from "../../src/server/services/targets.ts";
import { openTestUser } from "../database.ts";
import { entriesById, errorOf, foodsById, freeEntry, PUMPKIN_SEEDS } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const claude = { actor: "claude" as const };

test("ondalıklar bozulmadan saklanır: kayıtta, kütüphanede, hedefte ve profilde", async () => {
  const me = await openTestUser();
  const amounts = { energy: 0.1, protein: 0.2, fat: 1 / 3, sodium: 123456.789012345 };
  await saveFood(me, claude, { ...PUMPKIN_SEEDS, edible_ratio: 0.7, default_portion_g: 33.3, nutrients_per_100g: amounts });
  expect((await foodsById(me, [1]))[0]).toMatchObject({ edible_ratio: 0.7, default_portion_g: 33.3, nutrients_per_100g: amounts });
  await createEntries(me, claude, { entries: [freeEntry({ grams: 0.1, nutrients: amounts }), freeEntry({ nutrients: { energy: 0.2 } })] });
  expect((await entriesById(me, [1]))[0]).toMatchObject({ grams: 0.1, nutrients: amounts });
  await setTargets(me, claude, { targets: [{ nutrient_key: "vitamin_b6", amount: 1.3, type: "min", valid_from: "2026-12-19" }] });
  expect((await getTargets(me)).targets.find(({ key }) => key === "vitamin_b6")?.target?.amount).toBe(1.3);
  await updateProfile(me, claude, { weight_kg: 76.1, height_cm: 178.4 });
  expect(await getProfile(me)).toMatchObject({ weight_kg: 76.1, height_cm: 178.4 });
});

test("0,1 ile 0,2'nin toplamı 0,3 görünür; sayılar metin değil sayıdır", async () => {
  const me = await openTestUser();
  await createEntries(me, claude, { entries: [freeEntry({ nutrients: { vitamin_b6: 0.1 } }), freeEntry({ nutrients: { vitamin_b6: 0.2 } })] });
  const { nutrients, entry_count, logged_days } = await getSummary(me);
  expect(nutrients.find(({ key }) => key === "vitamin_b6")).toMatchObject({ total: 0.3, entries_with_data: 2 });
  expect([entry_count, logged_days]).toEqual([2, 1]);
});

test("zamanın yazılışı ve saat farkı olduğu gibi geri gelir, silinme anı ISO biçimindedir", async () => {
  const me = await openTestUser();
  const eaten_at = "2026-12-19T09:30:00.120-03:30";
  await createEntries(me, claude, { entries: [freeEntry({ eaten_at })] });
  expect((await listEntries(me)).entries[0]?.eaten_at).toBe(eaten_at);
  const { entry } = await deleteEntry(me, { ...claude, now: new Date("2026-12-19T12:34:56.789Z") }, { id: 1 });
  expect(entry.deleted_at).toBe("2026-12-19T12:34:56.789Z");
  expect((await entriesById(me, [1]))[0]?.deleted_at).toBe("2026-12-19T12:34:56.789Z");
});

test("yeni gün önce, gün içinde saat sırası, saatsiz kayıt gününün sonunda gelir", async () => {
  const me = await openTestUser();
  const at = (name: string, eaten_at: string) => freeEntry({ name, eaten_at });
  await createEntries(me, claude, {
    entries: [at("sabah", "2026-12-19T08:00:00+03:00"), at("saatsiz", "2026-12-19"), at("akşam", "2026-12-19T12:00:00-05:00"), at("dün", "2026-12-18")],
  });
  expect((await listEntries(me)).entries.map(({ name }) => name)).toEqual(["sabah", "akşam", "saatsiz", "dün"]);
});

test("tam sayının sınırındaki numara bulunamadı yanıtı alır, beklenmeyen hata değil", async () => {
  const me = await openTestUser();
  const id = Number.MAX_SAFE_INTEGER;
  expect((await errorOf(() => updateEntry(me, claude, { id, note: "x" }))).code).toBe("not_found");
  expect((await errorOf(() => deleteEntry(me, claude, { id }))).code).toBe("not_found");
  expect((await errorOf(() => saveFood(me, claude, { id, name: "x" }))).code).toBe("not_found");
});

test("metnin içindeki sıfır karakteri girdi hatasıdır; Postgres saklayamaz", async () => {
  const me = await openTestUser();
  const bad = "a\0b";
  for (const entry of [{ name: bad }, { note: bad }, { quantity_text: bad }]) {
    expect((await errorOf(() => createEntries(me, claude, { entries: [freeEntry(entry)] }))).code, JSON.stringify(entry)).toBe("invalid_input");
  }
  expect((await errorOf(() => saveFood(me, claude, { ...PUMPKIN_SEEDS, aliases: [bad] }))).code).toBe("invalid_input");
  expect((await errorOf(() => createEntries(me, { ...claude, client_request_id: bad }, { entries: [freeEntry()] }))).code).toBe("invalid_input");
  // Arama metni veritabanına gitmez, burada hata olması gerekmez.
  expect((await searchFoods(me, { query: bad })).total).toBe(0);
  expect((await listEntries(me, { query: bad })).total).toBe(0);
});
