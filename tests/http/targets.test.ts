import { expect, test } from "vitest";
import { listChanges } from "../../src/server/services/history.ts";
import { getTargetHistory, getTargets } from "../../src/server/services/targets.ts";
import { startSite } from "./helpers.ts";

const energy = (over: object = {}) => ({ nutrient_key: "energy", amount: 2400, type: "around", valid_from: "2026-12-19", ...over });

test("hedefler servisin yanıtının aynısıyla gelir; yazılan hedef manual olarak geçmişe düşer", async () => {
  const { me, call } = await startSite();
  const body = { targets: [energy()] };
  const { status, data } = await call("PUT", "/api/targets", { body, key: "h1" });
  expect(status).toBe(200);
  expect(data.changed).toEqual(body.targets);
  expect(data.current).toEqual(await getTargets(me));
  expect((await call("GET", "/api/targets?date=2026-12-18")).data).toEqual(await getTargets(me, { date: "2026-12-18" }));
  expect((await listChanges(me, { entity: "target", entity_id: "energy" })).changes).toMatchObject([
    { action: "create", actor: "manual", after: { amount: 2400 } },
  ]);
});

test("aynı istek yinelenince sonraki değişikliğin üstüne yazmaz; kimliksiz istek reddedilir", async () => {
  const { me, call } = await startSite();
  const first = { body: { targets: [energy()] }, key: "h1" };
  await call("PUT", "/api/targets", first);
  await call("PUT", "/api/targets", { body: { targets: [energy({ amount: 2000 })] }, key: "h2" });
  expect((await call("PUT", "/api/targets", first)).status).toBe(200);
  expect((await getTargets(me)).targets[0]?.target?.amount).toBe(2000);
  const missing = await call("PUT", "/api/targets", { body: first.body });
  expect(missing.status).toBe(400);
  expect(missing.data.problems).toMatchObject([{ field: "client_request_id" }]);
});

test("dört hedeften biri geçersizse hiçbiri yazılmaz; hata hangisi olduğunu söyler", async () => {
  const { me, call } = await startSite();
  const targets = [energy(), energy({ nutrient_key: "protein" }), energy({ nutrient_key: "carbs", amount: -5 }), energy({ nutrient_key: "fat" })];
  const { status, data } = await call("PUT", "/api/targets", { body: { targets }, key: "h1" });
  expect(status).toBe(400);
  expect(data.problems).toMatchObject([{ position: 3, field: "amount", received: -5 }]);
  expect((await getTargets(me)).targets.slice(0, 4).map(({ target }) => target)).toEqual([null, null, null, null]);
});

test("geçmiş ileri tarihli satırı da verir; bilinmeyen besin 400 döner", async () => {
  const { me, call } = await startSite();
  await call("PUT", "/api/targets", { body: { targets: [energy(), energy({ amount: null, valid_from: "2027-01-01" })] }, key: "h1" });
  const { data } = await call("GET", "/api/targets/energy/history");
  expect(data).toEqual(await getTargetHistory(me, { nutrient_key: "energy" }));
  expect(data.history).toMatchObject([{ amount: null, state: "upcoming" }, { amount: 2400, state: "current" }]);
  const unknown = await call("GET", "/api/targets/kalori/history");
  expect([unknown.status, unknown.data.problems[0].field]).toEqual([400, "nutrient_key"]);
});
