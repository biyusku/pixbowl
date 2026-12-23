import { expect, test } from "vitest";
import { createEntries } from "../../src/server/services/entries.ts";
import { getSeries } from "../../src/server/services/series.ts";
import { THREE_ENTRIES } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";

test("hafta tek istekte, servisin yanıtının aynısıyla gelir", async () => {
  const { me, call } = await startSite();
  await createEntries(me, { actor: "claude" }, { entries: THREE_ENTRIES });
  const week = { date_from: "2026-12-14", date_to: "2026-12-20" };
  const { status, data } = await call("GET", "/api/series?date_from=2026-12-14&date_to=2026-12-20&nutrient_keys=energy,iron");
  expect(status).toBe(200);
  expect(data).toEqual(await getSeries(me, { ...week, nutrient_keys: ["energy", "iron"] }));
  expect(data.days.map(({ entry_count }: { entry_count: number }) => entry_count)).toEqual([0, 0, 0, 0, 0, 3, 0]);
});

test("aşırı uzun aralık 400 ve kaç günün aşıldığıyla döner", async () => {
  const { call } = await startSite();
  const { status, data } = await call("GET", "/api/series?date_from=2026-01-01&date_to=2026-12-31");
  expect(status).toBe(400);
  expect(data.problems[0].message).toContain("en fazla 92 gün olmalı, istenen 365 gün");
});
