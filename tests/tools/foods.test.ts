import { expect, test } from "vitest";
import { searchFoods } from "../../src/server/services/foods.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";
import { saveFood } from "../foods.ts";
import { withoutWater } from "../../src/server/services/water-nutrient.ts";

const manual = { actor: "manual" as const };
const names = ({ data }: { data: any }) => data.foods.map((food: any) => food.name);

async function start() {
  const tools = await startTools();
  const plain = { source: "label" as const, nutrients_per_100g: { energy: 60, protein: 0 } };
  await saveFood(tools.me, manual, PUMPKIN_SEEDS);
  await saveFood(tools.me, manual, { ...plain, name: "Yoğurt (tam yağlı)", brand: "Köy" });
  await saveFood(tools.me, manual, { ...plain, name: "Ekmek" });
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
  const { call, me } = await startTools();
  const food = { source: "label" as const, nutrients_per_100g: { energy: 60 } };
  for (const name of ["Ton balığı", "Tonik"]) await saveFood(me, manual, { ...food, name });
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
  expect(full.data.foods).toEqual([{ id: 1, ...seeds, macros_per_portion: { energy: 172.2, protein: 9, carbs: null, fat: 14.7, fiber: null } }]);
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
  const added = await call("upsert_foods", { ...newId(), foods: [PUMPKIN_SEEDS] });
  expect(added.data).toEqual({
    foods: [{
      id: 1,
      name: "Kabak çekirdeği",
      default_portion_g: 30,
      macros_per_portion: { energy: 172.2, protein: 9, carbs: null, fat: 14.7, fiber: null },
      nutrients_per_100g: PUMPKIN_SEEDS.nutrients_per_100g,
    }],
    warnings: [],
  });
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
  const { data } = await call("upsert_foods", { ...newId(), foods: [{ id: 1, verified: true, nutrients_per_100g: { magnesium: 500, sodium: null } }] });
  expect(data.foods).toMatchObject([{ id: 1, name: "Kabak çekirdeği", nutrients_per_100g: { magnesium: 500, sodium: null } }]);
  expect(Object.keys(data.foods[0].nutrients_per_100g)).toHaveLength(2);
  const found = await call("search_foods", { include_nutrients: true, query: "kabak" });
  expect(found.data.foods).toMatchObject([{ verified: true, edible_ratio: 0.7 }]);
  expect(found.data.foods[0].nutrients_per_100g).toEqual({ energy: 574, protein: 30, fat: 49, magnesium: 500 });
  expect((await call("search_foods")).data.total).toBe(3);
});

test("aynı adla eklenen yiyecek, var olanın kimliğini söyleyen uyarıyla döner", async () => {
  const { call } = await start();
  const { isError, data } = await call("upsert_foods", { ...newId(), foods: [{ ...PUMPKIN_SEEDS, name: "kabak cekirdegi" }] });
  expect([isError, data.foods[0].id]).toEqual([false, 4]);
  expect(data.warnings).toMatchObject([{ code: "duplicate_food", message: expect.stringContaining("id 1") }]);
});

test("eksik alan, olmayan kimlik ve boş güncelleme araç hatasıdır, hiçbir şey yazmaz", async () => {
  const { call, me } = await start();
  const missing = await call("upsert_foods", { ...newId(), foods: [{ brand: "Köy" }] });
  expect(missing.data.problems.map((problem: any) => problem.field)).toEqual(["nutrients_per_100g", "name", "source"]);
  expect((await call("upsert_foods", { ...newId(), foods: [{ id: 99, name: "Yok" }] })).data.code).toBe("not_found");
  expect((await call("upsert_foods", { ...newId(), foods: [{ id: 1 }] })).isError).toBe(true);
  expect((await searchFoods(me)).total).toBe(3);
});

test("aynı istek yeniden gelince ikinci yiyecek eklenmez", async () => {
  const { call, me } = await startTools();
  const request = { ...newId(), foods: [PUMPKIN_SEEDS] };
  const first = await call("upsert_foods", request);
  expect((await call("upsert_foods", request)).data).toEqual(first.data);
  expect((await searchFoods(me)).total).toBe(1);
});

test("paketli ürün, tablet ve öğün: yanıt kısadır, porsiyonun makrolarını ve verilen besinleri verildikleri biçimde taşır", async () => {
  const { call } = await startTools();
  const entry = { eaten_at: "2026-12-19", meal: "lunch", source: "label", confidence: "high" };
  await call("log_entries", {
    ...newId(),
    entries: [
      { ...entry, name: "Ekmek", grams: 60, nutrients: { energy: 150, protein: 5, iron: 1 } },
      { ...entry, name: "Peynir", grams: 30, nutrients: { energy: 100, protein: 7.7 } },
    ],
  });
  const { data } = await call("upsert_foods", {
    ...newId(),
    foods: [
      { name: "Deneme tableti", brand: "Örnek", source: "label", default_portion_g: 1.3, nutrients_per_portion: { energy: 0, magnesium: 200, iron: null } },
      { name: "Her zamanki sandviç", from_entries: [1, 2] },
    ],
  });
  expect(data).toEqual({
    foods: [
      {
        id: 1,
        name: "Deneme tableti",
        brand: "Örnek",
        default_portion_g: 1.3,
        macros_per_portion: { energy: 0, protein: null, carbs: null, fat: null, fiber: null },
        nutrients_per_portion: { energy: 0, magnesium: 200, iron: null },
      },
      {
        id: 2,
        name: "Her zamanki sandviç",
        default_portion_g: 90,
        macros_per_portion: { energy: 250, protein: 12.7, carbs: null, fat: null, fiber: null },
        incomplete_nutrients: ["iron"],
      },
    ],
    warnings: [],
  });
  // Porsiyonun kalorisi aramada hazırdır; çevrilmiş 100 gram değeri artıksız yazılır (200 / 1,3 × 100).
  const { data: found } = await call("search_foods", { query: "tableti", include_nutrients: true });
  expect(found.foods).toMatchObject([{ macros_per_portion: { energy: 0 }, nutrients_per_100g: { magnesium: 15384.62 } }]);
  const removed = await call("upsert_foods", { ...newId(), foods: [{ id: 1, removed: true }] });
  expect(removed.data.foods).toMatchObject([{ id: 1, removed: true }]);
  expect(names(await call("search_foods"))).toEqual(["Her zamanki sandviç"]);
});

test("sığmayan ayrıntı atılır, kimliği söylenir; satırlar tamdır", async () => {
  const { call } = await startTools();
  const name = '"'.repeat(200);
  const nutrients = Object.fromEntries(withoutWater((await call("get_meta")).data.nutrients as { key: string }[]).map(({ key }) => [key, 88888.88]));
  const foods = Array.from({ length: 50 }, () => ({ name, brand: name, source: "label", default_portion_g: 999.99, nutrients_per_100g: nutrients }));
  const { data } = await call("upsert_foods", { ...newId(), foods });
  expect(data.foods.map(({ id }: any) => id)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1));
  const full = data.foods.filter((food: any) => food.nutrients_per_100g).map(({ id }: any) => id);
  expect(full.length).toBeGreaterThan(0);
  expect([...full, ...data.details_omitted_for]).toEqual(data.foods.map(({ id }: any) => id));
  expect(data.foods.at(-1)).toHaveProperty("macros_per_portion");
});
