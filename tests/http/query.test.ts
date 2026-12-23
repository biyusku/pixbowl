import { expect, test } from "vitest";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { freeEntry } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";

const claude = { actor: "claude" as const };
type Named = { key: string };

test("besin listesi virgülle de adı yineleyerek de verilir, servise liste olarak ulaşır", async () => {
  const { call } = await startSite();
  const keysOf = async (query: string) => {
    const { status, data } = await call("GET", `/api/summary?${query}`);
    return [status, data.nutrients?.map(({ key }: Named) => key)];
  };
  expect(await keysOf("nutrient_keys=iron,energy")).toEqual([200, ["energy", "iron"]]);
  expect(await keysOf("nutrient_keys=iron&nutrient_keys=energy")).toEqual([200, ["energy", "iron"]]);
  expect(await keysOf("nutrient_keys=iron")).toEqual([200, ["iron"]]);
});

test("true ve false doğru/yanlış olarak ulaşır; başka bir şey 400 verir", async () => {
  const { me, call } = await startSite();
  await createEntries(me, claude, { entries: [freeEntry(), freeEntry({ name: "Silinen" })] });
  await deleteEntry(me, claude, { id: 2 });
  const total = async (value: string) => (await call("GET", `/api/entries?include_deleted=${value}`)).data.total;
  expect([await total("true"), await total("false")]).toEqual([2, 1]);
  const { status, data } = await call("GET", "/api/entries?include_deleted=evet");
  expect(status).toBe(400);
  expect(data.problems).toMatchObject([{ field: "include_deleted", received: "evet", expected: "true ya da false olmalı" }]);
});

test("metin alanı sayıya benzese de metin kalır", async () => {
  const { me, call } = await startSite();
  await createEntries(me, claude, { entries: [freeEntry({ name: "Süt 100" }), freeEntry({ name: "Çay" })] });
  expect((await call("GET", "/api/entries?query=100")).data).toMatchObject({ total: 1, entries: [{ name: "Süt 100" }] });
});

test.each([
  ["/api/summary?nutrient_keys=", "nutrient_keys.0", ""],
  ["/api/summary?nutrient_keys=energy,kalori", "nutrient_keys.1", "kalori"],
  ["/api/summary?date=2026-12-19&date=2026-12-20", "date", ["2026-12-19", "2026-12-20"]],
  ["/api/entries?limit=1.5", "limit", 1.5],
  ["/api/entries?limit=", "limit", ""],
  ["/api/entries?limit=1e3", "limit", "1e3"],
  ["/api/entries?limit=5&limit=6", "limit", ["5", "6"]],
  ["/api/foods?constructor=1", "constructor", "1"],
  ["/api/series?date_from=2026-12-14", "date_to", null],
])("bozuk sorgu 500 değil, alanını söyleyen 400 verir: %s", async (path, field, received) => {
  const { call } = await startSite();
  const { status, data } = await call("GET", path);
  expect(status).toBe(400);
  expect(data.code).toBe("invalid_input");
  expect(data.problems).toMatchObject([{ field, received }]);
});
