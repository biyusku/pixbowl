import { expect, test } from "vitest";
import { searchFoods } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { PUMPKIN_SEEDS } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";
import { saveFood } from "../foods.ts";

test("yiyecek araması servisin yanıtının aynısıdır; sorgusuz istek hepsini verir", async () => {
  const { me, call } = await startSite();
  await saveFood(me, { actor: "claude" }, PUMPKIN_SEEDS);
  await saveFood(me, { actor: "claude" }, { ...PUMPKIN_SEEDS, name: "Ayran", aliases: [] });
  const { status, data } = await call("GET", `/api/foods?query=${encodeURIComponent("ÇEKİRDEĞİ")}`);
  expect(status).toBe(200);
  expect(data).toEqual(await searchFoods(me, { query: "çekirdeği" }));
  expect(data.foods).toMatchObject([{ name: "Kabak çekirdeği", default_portion_g: 30, edible_ratio: 0.7 }]);
  expect((await call("GET", "/api/foods?limit=1")).data).toMatchObject({ foods: [{ name: "Ayran" }], total: 2 });
  expect((await call("GET", "/api/foods?query=yok")).data).toEqual({ foods: [], total: 0 });
});

test("yiyecek çıkarılır ve geri getirilir; yazan kullanıcıdır, aynı kimlikle ikinci istek yeniden yazmaz", async () => {
  const { me, call } = await startSite();
  await saveFood(me, { actor: "claude" }, PUMPKIN_SEEDS);
  const removed = await call("DELETE", "/api/foods/1", { key: "bir" });
  expect(removed).toMatchObject({ status: 200, data: { food: { id: 1, name: "Kabak çekirdeği", deleted_at: expect.any(String) } } });
  expect((await call("DELETE", "/api/foods/1", { key: "bir" })).data).toEqual(removed.data);
  expect((await call("GET", "/api/foods")).data).toEqual({ foods: [], total: 0 });
  expect((await call("DELETE", "/api/foods/1", { key: "iki" })).status).toBe(409);

  expect(await call("POST", "/api/foods/1/restore", { key: "uc" })).toMatchObject({ status: 200, data: { food: { id: 1, deleted_at: null } } });
  expect((await call("GET", "/api/foods")).data.total).toBe(1);
  expect((await call("DELETE", "/api/foods/yok", { key: "dort" })).status).toBe(400);
  expect((await call("DELETE", "/api/foods/9", { key: "bes" })).status).toBe(404);
  expect((await listChanges(me)).changes.map(({ actor, action }) => [actor, action])).toEqual([["manual", "restore"], ["manual", "delete"], ["claude", "create"]]);
});
