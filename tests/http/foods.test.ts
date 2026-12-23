import { expect, test } from "vitest";
import { createFood, searchFoods } from "../../src/server/services/foods.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";

test("yiyecek araması servisin yanıtının aynısıdır; sorgusuz istek hepsini verir", async () => {
  const { db, call } = await startSite();
  await createFood(db, { actor: "claude" }, PUMPKIN_SEEDS);
  await createFood(db, { actor: "claude" }, { ...PUMPKIN_SEEDS, name: "Ayran", aliases: [] });
  const { status, data } = await call("GET", `/api/foods?query=${encodeURIComponent("ÇEKİRDEĞİ")}`);
  expect(status).toBe(200);
  expect(data).toEqual(await searchFoods(db, { query: "çekirdeği" }));
  expect(data.foods).toMatchObject([{ name: "Kabak çekirdeği", default_portion_g: 30, edible_ratio: 0.7 }]);
  expect((await call("GET", "/api/foods?limit=1")).data).toMatchObject({ foods: [{ name: "Ayran" }], total: 2 });
  expect((await call("GET", "/api/foods?query=yok")).data).toEqual({ foods: [], total: 0 });
});
