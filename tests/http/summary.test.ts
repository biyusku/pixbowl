import { expect, test } from "vitest";
import { createEntries } from "../../src/server/services/entries.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { THREE_ENTRIES } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";

test("gün özeti servisin yanıtının aynısıdır", async () => {
  const { db, call } = await startSite();
  await createEntries(db, { actor: "claude" }, { entries: THREE_ENTRIES });
  const { status, data } = await call("GET", "/api/summary?period=day&date=2026-12-19");
  expect(status).toBe(200);
  expect(data).toEqual(await getSummary(db, { period: "day", date: "2026-12-19" }));
  expect(data.entry_count).toBe(3);
  expect(data.nutrients.find(({ key }: { key: string }) => key === "energy").total).toBe(1095);
});

test("geçersiz gün 400 ve servisin sorun listesiyle döner", async () => {
  const { call } = await startSite();
  const { status, data } = await call("GET", "/api/summary?date=2026-02-30&gun=x");
  expect(status).toBe(400);
  expect(data.code).toBe("invalid_input");
  expect(data.problems.map(({ field }: { field: string }) => field)).toEqual(["date", "gun"]);
  expect(Object.keys(data)).toEqual(["code", "problems"]);
});
