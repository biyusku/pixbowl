import { expect, test } from "vitest";
import { listChanges } from "../../src/server/services/history.ts";
import { referenceValues } from "../../src/server/services/reference-values.ts";
import { startSite } from "./helpers.ts";

const BODY = { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "maintain" };

test("eksik profil önerisiz ve eksik alanlarıyla gelir; tamamlanınca yanıt yeni öneriyi taşır", async () => {
  const { me, call } = await startSite();
  const empty = await call("GET", "/api/profile");
  expect(empty.status).toBe(200);
  expect(empty.data).toMatchObject({ profile: { weight_kg: null, day_start: "04:00" }, suggestion: null, reference_values: null, basis: null });
  expect(empty.data.missing_fields).toEqual(["birth_year", "sex", "height_cm", "weight_kg", "activity_level", "goal"]);

  const { status, data } = await call("PATCH", "/api/profile", { body: BODY, key: "p1" });
  expect(status).toBe(200);
  expect(data).toEqual({
    profile: { ...BODY, time_zone: "Europe/Istanbul", day_start: "04:00" },
    missing_fields: [],
    suggestion: { energy: 2375, protein: 122, carbs: 294, fat: 79 },
    reference_values: referenceValues("male", 30),
    basis: { age: 30, basal_energy: 1728, maintenance_energy: 2375, goal: "maintain" },
  });
  expect((await call("GET", "/api/profile")).data).toEqual(data);
  expect((await listChanges(me, { entity: "profile", entity_id: "1" })).changes).toMatchObject([{ actor: "manual", action: "update" }]);
});

test("öneri kendiliğinden hedef olmaz", async () => {
  const { call } = await startSite();
  await call("PATCH", "/api/profile", { body: BODY, key: "p1" });
  const { data } = await call("GET", "/api/targets");
  expect(data.targets.slice(0, 4).map(({ target }: { target: unknown }) => target)).toEqual([null, null, null, null]);
});

test("geçersiz değer 400, kimliksiz istek 400 döner; hiçbir şey yazılmaz", async () => {
  const { call } = await startSite();
  const wrong = await call("PATCH", "/api/profile", { body: { height_cm: 1.78, weight_kg: 76 }, key: "p1" });
  expect(wrong.status).toBe(400);
  expect(wrong.data.problems).toMatchObject([{ field: "height_cm", received: 1.78 }]);
  expect((await call("PATCH", "/api/profile", { body: BODY })).status).toBe(400);
  expect((await call("GET", "/api/profile")).data.profile).toMatchObject({ height_cm: null, weight_kg: null });
});
