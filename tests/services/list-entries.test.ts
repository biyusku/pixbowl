import { expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { createEntries, deleteEntry, listEntries } from "../../src/server/services/entries.ts";
import { freeEntry, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };
type Filter = Parameters<typeof listEntries>[1];

async function setup() {
  const db = await openTestDatabase();
  const entry = (name: string, eaten_at: string, over: object = {}) => freeEntry({ name, eaten_at, ...over });
  await createEntries(db, claude, {
    entries: [
      entry("Saatsiz", "2026-12-19"),
      entry("Akşam", "2026-12-19T19:00:00+03:00", { meal: "dinner", note: "ÇİĞ köfte" }),
      // Yazılı saati daha küçük ama an olarak Akşam'dan sonra.
      entry("Gece", "2026-12-19T18:00:00+00:00", { meal: "snack", quantity_text: "2 küçük paket" }),
      entry("Sabah", "2026-12-19T08:00:00+03:00", { meal: "breakfast" }),
      entry("Dün", "2026-12-18"),
      entry("Silinen", "2026-12-18"),
    ],
  });
  await deleteEntry(db, claude, { id: 6 });
  return async (filter?: Filter) => (await listEntries(db, filter)).entries.map((item) => item.name);
}

test("en yeni gün başta, gün içinde yenme anına göre; silinen görünmez", async () => {
  expect(await (await setup())()).toEqual(["Sabah", "Akşam", "Gece", "Saatsiz", "Dün"]);
});

test.each([
  ["tek gün", { date_from: "2026-12-18", date_to: "2026-12-18" }, ["Dün"]],
  ["başlangıç", { date_from: "2026-12-19" }, ["Sabah", "Akşam", "Gece", "Saatsiz"]],
  ["bitiş", { date_to: "2026-12-18" }, ["Dün"]],
  ["öğün", { meal: "dinner" }, ["Akşam"]],
  ["adda arama", { query: "aksam" }, ["Akşam"]],
  ["notta arama", { query: "çiğ KÖFTE" }, ["Akşam"]],
  ["miktar metninde arama", { query: "kucuk paket" }, ["Gece"]],
  ["eşleşmeyen arama", { query: "pilav" }, []],
  ["silinenlerle", { date_to: "2026-12-18", include_deleted: true }, ["Dün", "Silinen"]],
  ["sayfa", { limit: 2, offset: 1 }, ["Akşam", "Gece"]],
] as [string, Filter, string[]][])("%s", async (_name, filter, names) => {
  expect(await (await setup())(filter)).toEqual(names);
});

test("toplam, sayfadan bağımsızdır ve kayıtlar besinleriyle döner", async () => {
  const db = await openTestDatabase();
  await createEntries(db, { actor: "manual" }, { entries: [freeEntry(), freeEntry(), freeEntry()] });
  const page = await listEntries(db, { limit: 1 });
  expect(page.total).toBe(3);
  expect(page.entries).toMatchObject([{ id: 1, created_by: "manual", nutrients: { energy: 180, protein: 9 } }]);
});

test("ters tarih aralığı boş liste değil hata verir", async () => {
  const db = await openTestDatabase();
  const reversed = { date_from: "2026-12-19", date_to: "2026-12-18" };
  expect((await problemsOf(() => listEntries(db, reversed)))[0]).toMatchObject({ field: "date_to", received: "2026-12-18" });
});
