import { describe, expect, test } from "vitest";
import { getSummary } from "../../src/server/services/summary.ts";
import { logWater } from "../../src/server/services/water.ts";
import { startSite } from "./helpers.ts";

const TODAY = "2026-12-19";

describe("su uçları", () => {
  test("su eklenir, silinir ve geri getirilir; her yanıt günün suyunu özettekiyle aynı verir", async () => {
    const { me, call } = await startSite();
    const water = async () => {
      const { water, nutrients } = await getSummary(me, { date: TODAY });
      return { water, total: nutrients.find(({ key }) => key === "water")?.total };
    };
    const added = await call("POST", "/api/water", { body: { drinks: [{ amount_ml: 330, drunk_at: "2026-12-19T09:10:00+03:00" }] }, key: "k1" });
    expect(added.status).toBe(200);
    const [drink] = added.data.added;
    expect(drink).toMatchObject({ amount_ml: 330, day: TODAY, created_by: "manual" });
    const { drinks, next_amount_ml, nutrient, date } = added.data.days[0];
    expect(date).toBe(TODAY);
    expect(nutrient.total).toBe(330);
    expect(await water()).toEqual({ water: { drinks, next_amount_ml }, total: 330 });

    const removed = await call("DELETE", `/api/water/${drink.id}`, { key: "k2" });
    expect(removed.data.days[0]).toMatchObject({ drinks: [], next_amount_ml: 250, nutrient: { total: null } });
    const restored = await call("POST", `/api/water/${drink.id}/restore`, { key: "k3" });
    expect(restored.data.days[0].drinks).toEqual(drinks);
    expect((await water()).total).toBe(330);
  });

  test("aynı istek kimliği ikinci su yazmaz; kimliksiz istek yazılmaz", async () => {
    const { me, call } = await startSite();
    const body = { drinks: [{ amount_ml: 250 }] };
    const [first, second] = [await call("POST", "/api/water", { body, key: "k1" }), await call("POST", "/api/water", { body, key: "k1" })];
    expect(second.data).toEqual(first.data);
    expect((await call("POST", "/api/water", { body })).status).toBe(400);
    expect((await getSummary(me, { date: TODAY })).water?.drinks).toHaveLength(1);
  });

  test("yazan istekten alınmaz: Claude'un suyu düğmenin miktarını değiştirmez, sitenin suyu kişinindir", async () => {
    const { me, call } = await startSite();
    for (const body of [{ drinks: [{ amount_ml: 250, created_by: "claude" }] }, { drinks: [{ amount_ml: 250 }], actor: "claude" }]) {
      expect((await call("POST", "/api/water", { body, key: "k1" })).status).toBe(400);
    }
    await logWater(me, { actor: "claude" }, { drinks: [{ amount_ml: 200 }] });
    expect((await call("GET", "/api/summary")).data.water).toMatchObject({ next_amount_ml: 250, drinks: [{ created_by: "claude" }] });
  });

  test("numara olmayan adres 400, olmayan su 404, silinmiş su 409 alır", async () => {
    const { me, call } = await startSite();
    const { added } = await logWater(me, { actor: "claude" }, { drinks: [{ amount_ml: 200 }] });
    expect((await call("DELETE", "/api/water/abc", { key: "k1" })).status).toBe(400);
    expect((await call("DELETE", "/api/water/999", { key: "k2" })).status).toBe(404);
    expect((await call("POST", `/api/water/${added[0]?.id}/restore`, { key: "k3" })).status).toBe(409);
  });
});
