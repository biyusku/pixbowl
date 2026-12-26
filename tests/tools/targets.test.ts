import { expect, test } from "vitest";
import { listChanges } from "../../src/server/services/history.ts";
import { getTargets, setTargets } from "../../src/server/services/targets.ts";
import { newId, startTools } from "./helpers.ts";

const targetOf = (data: any, key: string) => data.targets.find((item: any) => item.key === key);

test("get_targets o gün geçerli hedefleri ve hedefsiz besinleri verir", async () => {
  const { call, me } = await startTools();
  await setTargets(me, { actor: "manual" }, {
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
    (await getTargets(me, { date: "2026-12-18" })).targets.flatMap(({ key, target }) => (target ? [[key, target.amount]] : [])),
  );
});

const energy = { nutrient_key: "energy", amount: 2400, type: "min", valid_from: "2026-12-19" };
const iron = { nutrient_key: "iron", amount: 10, type: "min", valid_from: "2026-12-19" };

test("set_targets birden çok hedefi başlangıç tarihiyle değiştirir, eski gün eski hedefi gösterir", async () => {
  const { call, me } = await startTools();
  const { isError, data } = await call("set_targets", { ...newId(), targets: [energy, iron] });
  expect(isError).toBe(false);
  expect(data.changed).toEqual([energy, iron]);
  expect([targetOf(data, "energy").amount, targetOf(data, "iron").amount]).toEqual([2400, 10]);

  expect(targetOf((await call("get_targets", { date: "2026-12-18" })).data, "iron").amount).toBe(8);
  expect(targetOf((await call("get_targets")).data, "iron").amount).toBe(10);
  expect((await listChanges(me)).changes.map((change) => [change.entity, change.actor])).toEqual([
    ["target", "claude"],
    ["target", "claude"],
  ]);
});

test("amount: null hedefi kaldırır; ileri tarihli hedef bugünün listesinde görünmez", async () => {
  const { call } = await startTools();
  const removed = await call("set_targets", { ...newId(), targets: [{ ...iron, amount: null }] });
  expect(removed.data.without_target).toContain("iron");
  const later = await call("set_targets", { ...newId(), targets: [{ ...energy, valid_from: "2027-01-01" }] });
  expect(later.data.without_target).toContain("energy");
  expect(targetOf((await call("get_targets", { date: "2027-01-01" })).data, "energy").amount).toBe(2400);
});

test("biri geçersizse hiçbiri yazılmaz; aynı istek ikinci kez yazmaz", async () => {
  const { call, me } = await startTools();
  const wrong = await call("set_targets", { ...newId(), targets: [energy, { ...iron, amount: -1 }, { ...iron, nutrient_key: "demir" }] });
  expect(wrong.isError).toBe(true);
  expect(targetOf((await call("get_targets")).data, "energy")).toBeUndefined();

  const request = { ...newId(), targets: [energy] };
  const first = await call("set_targets", request);
  expect((await call("set_targets", request)).data).toEqual(first.data);
  expect((await listChanges(me)).changes).toHaveLength(1);
});

test("set_targets around türünü yazar; get_summary üç türü ayırt eder", async () => {
  const { call } = await startTools();
  const around = { nutrient_key: "energy", amount: 2000, type: "around", valid_from: "2026-12-19" };
  const { isError, data } = await call("set_targets", { ...newId(), targets: [around] });
  expect(isError).toBe(false);
  expect(targetOf(data, "energy")).toMatchObject({ amount: 2000, type: "around" });
  expect(targetOf((await call("get_targets")).data, "energy").type).toBe("around");
  // Beş katı yenmiş gün "tamam" değil "aşıldı"dır.
  await call("log_entries", {
    ...newId(),
    entries: [{ eaten_at: "2026-12-19", meal: "lunch", name: "Ziyafet", nutrients: { energy: 10000 }, source: "general_estimate", confidence: "low" }],
  });
  const summary = (await call("get_summary")).data;
  expect(summary.nutrients.find((line: any) => line.key === "energy")).toMatchObject({
    target: { amount: 2000, type: "around" },
    target_percent: 500,
    status: "over",
  });
});

test("açıklamalar üç hedef türünü ve durumların anlamını söyler", async () => {
  const { client } = await startTools();
  const { tools } = await client.listTools();
  // Uzun anlam tek yerdedir, hedef türü alanında; ötekiler oraya gönderir.
  const type = JSON.stringify(tools.find(({ name }) => name === "set_targets")?.inputSchema);
  expect(type).toContain("around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır)");
  expect(type).toMatch(/max: aşılmayacak/);
  for (const name of ["get_summary", "get_targets"]) {
    expect(tools.find((tool) => tool.name === name)?.description).toContain("type'ın anlamı set_targets'ta");
  }
  expect(tools.find(({ name }) => name === "get_summary")?.description).toContain("around hedefin %110 üstü");
});
