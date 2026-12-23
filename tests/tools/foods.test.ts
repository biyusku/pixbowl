import { expect, test } from "vitest";
import { createFood, searchFoods } from "../../src/server/services/foods.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
const names = ({ data }: { data: any }) => data.foods.map((food: any) => food.name);

async function start() {
  const tools = await startTools();
  const plain = { source: "label" as const, nutrients_per_100g: { energy: 60, protein: 0 } };
  await createFood(tools.db, manual, PUMPKIN_SEEDS);
  await createFood(tools.db, manual, { ...plain, name: "Yoğurt (tam yağlı)", brand: "Köy" });
  await createFood(tools.db, manual, { ...plain, name: "Ekmek" });
  return tools;
}

test("yazım ve ek farkına rağmen doğru yiyeceği bulur, eşleşme yoksa boş liste döner", async () => {
  const { call } = await start();
  for (const [query, name] of [
    ["kabak cekirdegi", "Kabak çekirdeği"],
    ["çekirdek", "Kabak çekirdeği"],
    ["yoğurdu", "Yoğurt (tam yağlı)"],
    ["ekmeği", "Ekmek"],
  ]) {
    expect(names(await call("search_foods", { query }))).toEqual([name]);
  }
  expect(await call("search_foods", { query: "çekirdekk" })).toMatchObject({
    isError: false,
    data: { foods: [], total: 0, next_offset: null },
  });
});

test("eki atılan kök başka bir sözcüğün parçasıyla eşleşmez", async () => {
  const { call, db } = await startTools();
  const food = { source: "label" as const, nutrients_per_100g: { energy: 60 } };
  for (const name of ["Ton balığı", "Tonik"]) await createFood(db, manual, { ...food, name });
  expect(names(await call("search_foods", { query: "tonu" }))).toEqual(["Ton balığı"]);
});

test("varsayılan yanıt makroları, include_nutrients bilinen bütün besinleri taşır", async () => {
  const { call } = await start();
  const short = await call("search_foods", { query: "ekmek" });
  expect(short.data.foods).toEqual([
    {
      id: 3,
      name: "Ekmek",
      source: "label",
      verified: false,
      macros_per_100g: { energy: 60, protein: 0, carbs: null, fat: null, fiber: null },
    },
  ]);
  const full = await call("search_foods", { query: "kabak", include_nutrients: true });
  const { brand: _brand, ...seeds } = PUMPKIN_SEEDS;
  expect(full.data.foods).toEqual([{ id: 1, ...seeds }]);
});

test("sayfalar ve next_offset", async () => {
  const { call } = await start();
  const first = await call("search_foods", { limit: 2 });
  expect([names(first).length, first.data.total, first.data.next_offset]).toEqual([2, 3, 2]);
  const second = await call("search_foods", { limit: 2, offset: 2 });
  expect([names(second).length, second.data.next_offset]).toEqual([1, null]);
});

test("eklenen yiyecek hemen aranır ve kabuklu gramla kaydedilir", async () => {
  const { call } = await startTools();
  const added = await call("upsert_food", { ...newId(), ...PUMPKIN_SEEDS });
  expect(added.data).toMatchObject({ food: { id: 1, edible_ratio: 0.7 }, warnings: [] });
  const found = await call("search_foods", { query: "kabak cekirdegi" });
  const logged = await call("log_entries", {
    ...newId(),
    entries: [
      { eaten_at: "2026-12-19", meal: "snack", food_id: found.data.foods[0].id, grams: 80, grams_basis: "with_shell", source: "weighed", confidence: "high" },
    ],
  });
  // 80 g × 0,70 = 56 g; 574 × 0,56 = 321,44 kcal, tam sayıyla gösterilir.
  expect(logged.data.entries[0]).toMatchObject({ grams: 80, edible_grams: 56, energy: 321 });
});

test("id varsa yalnızca verilen alanlar değişir", async () => {
  const { call } = await start();
  const { data } = await call("upsert_food", {
    ...newId(),
    id: 1,
    verified: true,
    nutrients_per_100g: { magnesium: 500, sodium: null },
  });
  expect(data.food).toMatchObject({ id: 1, name: "Kabak çekirdeği", verified: true, edible_ratio: 0.7 });
  expect(data.food.nutrients_per_100g).toEqual({ energy: 574, protein: 30, fat: 49, magnesium: 500 });
  expect((await call("search_foods")).data.total).toBe(3);
});

test("aynı adla eklenen yiyecek, var olanın kimliğini söyleyen uyarıyla döner", async () => {
  const { call } = await start();
  const { isError, data } = await call("upsert_food", { ...newId(), ...PUMPKIN_SEEDS, name: "kabak cekirdegi" });
  expect([isError, data.food.id]).toEqual([false, 4]);
  expect(data.warnings).toMatchObject([{ code: "duplicate_food", message: expect.stringContaining("id 1") }]);
});

test("eksik alan, olmayan kimlik ve boş güncelleme araç hatasıdır, hiçbir şey yazmaz", async () => {
  const { call, db } = await start();
  const missing = await call("upsert_food", { ...newId(), brand: "Köy" });
  expect(missing.data.problems.map((problem: any) => problem.field)).toEqual(["name", "source", "nutrients_per_100g"]);
  expect((await call("upsert_food", { ...newId(), id: 99, name: "Yok" })).data.code).toBe("not_found");
  expect((await call("upsert_food", { ...newId(), id: 1 })).isError).toBe(true);
  expect((await searchFoods(db)).total).toBe(3);
});

test("aynı istek yeniden gelince ikinci yiyecek eklenmez", async () => {
  const { call, db } = await startTools();
  const request = { ...newId(), ...PUMPKIN_SEEDS };
  const first = await call("upsert_food", request);
  expect((await call("upsert_food", request)).data).toEqual(first.data);
  expect((await searchFoods(db)).total).toBe(1);
});
