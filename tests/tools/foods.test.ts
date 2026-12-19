import { expect, test } from "vitest";
import { createFood } from "../../src/server/services/foods.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
const names = ({ data }: { data: any }) => data.foods.map((food: any) => food.name);

async function start() {
  const tools = await startTools();
  const plain = { source: "label" as const, nutrients_per_100g: { energy: 60, protein: 0 } };
  createFood(tools.db, manual, PUMPKIN_SEEDS);
  createFood(tools.db, manual, { ...plain, name: "Yoğurt (tam yağlı)", brand: "Köy" });
  createFood(tools.db, manual, { ...plain, name: "Ekmek" });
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
