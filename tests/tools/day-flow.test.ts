import { expect, test } from "vitest";
import { newId, startTools } from "./helpers.ts";

const lineOf = (summary: any, key: string) => summary.nutrients.find((item: any) => item.key === key);
const totals = (summary: any, ...keys: string[]) => keys.map((key) => lineOf(summary, key)?.total);

/** Claude'un bir günde yapacağı çağrılar. Bütün sayılar yorumlarda elle hesaplanmıştır. */
test("bir günün akışı: arama, yiyecek ekleme, kayıt, düzeltme, silme, geri getirme", async () => {
  const { call: callAny } = await startTools();
  const call = async (name: string, args: object = {}) => {
    const { isError, text, data } = await callAny(name, args);
    expect(isError, `${name}: ${text}`).toBe(false);
    return data;
  };
  const write = (name: string, args: object) => call(name, { ...newId(), ...args });

  expect(await call("get_meta")).toMatchObject({ today: "2026-12-19", day_start: "04:00" });
  expect((await call("search_foods", { query: "yulaf" })).foods).toEqual([]);

  const added = await write("upsert_foods", {
    foods: [{ name: "Yulaf ezmesi", source: "label", nutrients_per_100g: { energy: 380, protein: 13, carbs: 60, fat: 7, fiber: 10, iron: 4 } }],
  });
  const [oats] = added.foods;
  expect((await call("search_foods", { query: "yulaf" })).foods).toMatchObject([{ id: oats.id }]);

  const free = { source: "general_estimate", confidence: "medium" };
  const logged = await write("log_entries", {
    entries: [
      { eaten_at: "2026-12-19T08:30:00+03:00", meal: "breakfast", food_id: oats.id, grams: 60, source: "weighed", confidence: "high" },
      { ...free, eaten_at: "2026-12-19T13:00:00+03:00", meal: "lunch", name: "Tavuklu pilav", nutrients: { energy: 650, protein: 35, sodium: 1500 } },
      { ...free, eaten_at: "2026-12-19", meal: "lunch", name: "Ayran", nutrients: { energy: 75, protein: 4, sodium: 900 } },
      // Gün 04:00'te başlar: 01:30 önceki güne aittir.
      { ...free, eaten_at: "2026-12-19T01:30:00+03:00", meal: "snack", name: "Süt", nutrients: { energy: 120 } },
    ],
  });
  expect(logged.warnings).toEqual([]);
  const [oatsId, , ayranId, milkId] = logged.entries.map((entry: any) => entry.id);
  expect(logged.entries.map((entry: any) => [entry.day, entry.energy])).toEqual([
    ["2026-12-19", 228], // 380 × 0,60
    ["2026-12-19", 650],
    ["2026-12-19", 75],
    ["2026-12-18", 120],
  ]);
  const [yesterday, today] = logged.day_summaries;
  expect([yesterday.date, ...totals(yesterday, "energy", "protein")]).toEqual(["2026-12-18", 120, null]);
  // 228 + 650 + 75 = 953 kcal; 7,8 + 35 + 4 = 46,8 g protein, gösterilen 47; sodyum 2400 / 2300 = %104.
  expect([today.date, ...totals(today, "energy", "protein", "sodium")]).toEqual(["2026-12-19", 953, 47, 2400]);
  expect(lineOf(today, "sodium")).toMatchObject({ target_percent: 104, status: "over", entries_with_data: 2 });

  const before = await call("get_summary");
  expect(totals(before, "energy", "protein", "carbs", "fat", "fiber", "sodium")).toEqual([953, 47, 36, 4, 6, 2400]);
  // Demir yalnızca yulafta: 4 × 0,60 = 2,4 mg; 2,4 / 8 = %30.
  expect(lineOf(before, "iron")).toMatchObject({ total: 2.4, entries_with_data: 1, target_percent: 30, status: "low" });
  expect(before.entry_count).toBe(3);
  expect(before.no_data).toContain("magnesium");

  // 90 g yulaf: 342 kcal, 11,7 g protein. 342 + 650 + 75 = 1067; 11,7 + 35 + 4 = 50,7, gösterilen 51.
  const updated = await write("update_entries", { entries: [{ id: oatsId, grams: 90 }] });
  expect(updated.entries).toMatchObject([{ id: oatsId, grams: 90, macros: { energy: 342, protein: 12, carbs: 54, fat: 6, fiber: 9 } }]);
  expect(totals(updated.day_summaries[0], "energy", "protein")).toEqual([1067, 51]);

  // Ayran çıkınca 1067 - 75 = 992; sodyum 1500, sınırın altında olduğu için kısa özette yok.
  const deleted = await write("delete_entry", { id: ayranId });
  expect(totals(deleted.day_summaries[0], "energy", "protein", "sodium")).toEqual([992, 47, undefined]);
  expect((await call("list_entries", { date_from: "2026-12-18" })).entries.map((entry: any) => entry.id)).not.toContain(ayranId);

  const restored = await write("restore_entry", { id: ayranId });
  expect(totals(restored.day_summaries[0], "energy", "protein", "sodium")).toEqual([1067, 51, 2400]);

  const after = await call("get_summary");
  expect(totals(after, "energy", "protein", "carbs", "fat", "fiber", "iron", "sodium")).toEqual([1067, 51, 54, 6, 9, 3.6, 2400]);
  // Hafta iki kayıtlı gündür: (1067 + 120) / 2 = 593,5, gösterilen 594.
  const week = await call("get_summary", { period: "week", nutrient_keys: ["energy"] });
  expect(week).toMatchObject({ logged_days: 2, entry_count: 4, nutrients: [{ total: 1187, daily_average: 594 }] });
  expect((await call("list_entries", { query: "süt" })).entries).toMatchObject([{ id: milkId, day: "2026-12-18" }]);
});
