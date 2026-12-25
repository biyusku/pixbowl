import { expect, test } from "vitest";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { freeEntry, THREE_ENTRIES } from "../services/helpers.ts";
import { startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
const ids = ({ data }: { data: any }) => data.entries.map((entry: any) => entry.id);

async function start() {
  const tools = await startTools();
  await createEntries(tools.me, manual, {
    entries: [...THREE_ENTRIES, freeEntry({ eaten_at: "2026-12-18T20:00:00+03:00", meal: "dinner", note: "evde" })],
  });
  return tools;
}

test("varsayılan yanıt makroları taşır; bilinmeyen null, boş alan yazılmaz", async () => {
  const { call } = await start();
  const { data } = await call("list_entries");
  expect(ids({ data })).toEqual([1, 2, 3, 4]);
  expect([data.total, data.next_offset]).toEqual([4, null]);
  expect(data.entries[0]).toEqual({
    id: 1,
    day: "2026-12-19",
    meal: "lunch",
    name: "Soslu makarna",
    source: "label",
    confidence: "high",
    macros: { energy: 620, protein: 14, carbs: null, fat: null, fiber: null },
  });
  expect(data.entries[3]).toMatchObject({ day: "2026-12-18", eaten_at: "2026-12-18T20:00:00+03:00", note: "evde" });
});

test("include_nutrients bilinen bütün besinleri özetlerden ince verir", async () => {
  const { call } = await start();
  const { data } = await call("list_entries", { include_nutrients: true, query: "cekirdek" });
  expect(data.entries).toHaveLength(1);
  expect(data.entries[0].nutrients).toEqual({ energy: 320, protein: 16.8, magnesium: 308 });
  expect(data.entries[0]).not.toHaveProperty("macros");
});

test("tarih, öğün ve metinle süzülür, sayfalanır", async () => {
  const { call } = await start();
  expect(ids(await call("list_entries", { date_from: "2026-12-19", date_to: "2026-12-19", meal: "snack" }))).toEqual([2, 3]);
  expect(ids(await call("list_entries", { query: "EVDE" }))).toEqual([4]);
  expect(await call("list_entries", { query: "lahmacun" })).toMatchObject({ isError: false, data: { entries: [], total: 0, next_offset: null } });
  const first = await call("list_entries", { limit: 3 });
  expect([ids(first), first.data.next_offset]).toEqual([[1, 2, 3], 3]);
  const second = await call("list_entries", { limit: 3, offset: 3 });
  expect([ids(second), second.data.next_offset]).toEqual([[4], null]);
  expect(await call("list_entries", { date_from: "2026-12-19", date_to: "2026-12-18" })).toMatchObject({ isError: true });
});

test("silinmişler yalnızca istenince ve deleted_at ile gelir", async () => {
  const { call, me } = await start();
  await deleteEntry(me, manual, { id: 2 });
  expect(ids(await call("list_entries"))).toEqual([1, 3, 4]);
  const { data } = await call("list_entries", { include_deleted: true });
  expect(data.entries.filter((entry: any) => entry.deleted_at).map((entry: any) => entry.id)).toEqual([2]);
});

test("uzun kayıtlarda sayfa bütçede kesilir, next_offset ile hepsi eksiksiz alınır", async () => {
  const { call, me } = await startTools();
  const long = freeEntry({ note: "n".repeat(1000), quantity_text: "q".repeat(200) });
  await createEntries(me, manual, { entries: Array.from({ length: 60 }, () => long) });
  const seen: number[] = [];
  let offset: number | null = 0;
  let pages = 0;
  while (offset !== null) {
    const { text, data }: { text: string; data: any } = await call("list_entries", { limit: 200, offset });
    expect(JSON.stringify({ text, data }).length).toBeLessThan(91_000);
    seen.push(...ids({ data }));
    offset = data.next_offset;
    pages += 1;
  }
  expect(pages).toBeGreaterThan(1);
  expect(seen).toEqual(Array.from({ length: 60 }, (_, index) => index + 1));
});
