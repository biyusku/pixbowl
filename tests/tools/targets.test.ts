import { expect, test } from "vitest";
import { getTargets, setTargets } from "../../src/server/services/targets.ts";
import { startTools } from "./helpers.ts";

const targetOf = (data: any, key: string) => data.targets.find((item: any) => item.key === key);

test("get_targets o gün geçerli hedefleri ve hedefsiz besinleri verir", async () => {
  const { call, db } = await startTools();
  setTargets(db, { actor: "manual" }, {
    targets: [{ nutrient_key: "energy", amount: 2500, type: "min", valid_from: "2026-12-19" }],
  });
  const today = await call("get_targets");
  expect(today.data.date).toBe("2026-12-19");
  expect(targetOf(today.data, "energy")).toEqual({ key: "energy", unit: "kcal", amount: 2500, type: "min", valid_from: "2026-12-19" });
  expect(targetOf(today.data, "sodium")).toMatchObject({ unit: "mg", amount: 2300, type: "max" });
  expect(today.data.targets.length + today.data.without_target.length).toBe(24);

  const yesterday = await call("get_targets", { date: "2026-12-18" });
  expect(targetOf(yesterday.data, "energy")).toBeUndefined();
  expect(yesterday.data.without_target).toContain("energy");
  expect(yesterday.data.targets.map((item: any) => [item.key, item.amount])).toEqual(
    getTargets(db, { date: "2026-12-18" }).targets.flatMap(({ key, target }) => (target ? [[key, target.amount]] : [])),
  );
});
