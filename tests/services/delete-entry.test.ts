import { expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { createEntries, deleteEntry, readEntries, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { errorOf, freeEntry } from "./helpers.ts";

const claude = { actor: "claude" as const };
const manual = { actor: "manual" as const };
const energyOn = (db: ReturnType<typeof openDatabase>["db"]) =>
  getSummary(db, { date: "2026-12-19" }).nutrients[0]?.total;

const withTwo = () => {
  const { db } = openDatabase(":memory:");
  createEntries(db, claude, {
    entries: [freeEntry({ nutrients: { energy: 100 }, confidence: "low" }), freeEntry({ nutrients: { energy: 40 } })],
  });
  return db;
};

test("silinen kayıt özetten düşer, geri getirilince döner; geçmişte kimin yaptığı görünür", () => {
  const db = withTwo();
  const [original] = readEntries(db, [1]);
  const now = new Date("2026-12-19T20:00:00Z");

  const deleted = deleteEntry(db, { ...manual, now }, { id: 1 });
  expect(deleted.entry.deleted_at).toBe("2026-12-19T20:00:00.000Z");
  expect(deleted.day_summaries).toEqual([getSummary(db, { date: "2026-12-19" })]);
  expect(deleted.day_summaries[0]).toMatchObject({
    entry_count: 1,
    logged_days: 1,
    low_confidence_energy: { amount: 0, percent: 0 },
  });
  expect(energyOn(db)).toBe(40);

  const restored = restoreEntry(db, { ...claude, now }, { id: 1 });
  expect(restored.entry).toEqual(original);
  expect(restored.day_summaries[0]?.entry_count).toBe(2);
  expect(energyOn(db)).toBe(140);

  expect(listChanges(db, { entity: "entry", entity_id: "1" }).changes).toMatchObject([
    { action: "restore", actor: "claude", before: { deleted_at: now.toISOString() }, after: { deleted_at: null } },
    { action: "delete", actor: "manual", at: now.toISOString(), before: { deleted_at: null }, after: original && { name: original.name } },
    { action: "create", actor: "claude" },
  ]);
});

test("bütün kayıtları silinen gün kayıtlı gün sayılmaz", () => {
  const db = withTwo();
  createEntries(db, claude, { entries: [freeEntry({ eaten_at: "2026-12-18", nutrients: { energy: 900 } })] });
  deleteEntry(db, claude, { id: 3 });
  expect(getSummary(db, { period: "week", date: "2026-12-19" })).toMatchObject({ logged_days: 1, entry_count: 2 });
});

test("silinmiş kayıt yeniden silinemez ve düzeltilemez, silinmemiş kayıt geri getirilemez", () => {
  const db = withTwo();
  expect(errorOf(() => restoreEntry(db, claude, { id: 1 })).code).toBe("conflict");
  deleteEntry(db, claude, { id: 1 });
  expect(errorOf(() => deleteEntry(db, claude, { id: 1 })).code).toBe("conflict");
  expect(errorOf(() => updateEntry(db, claude, { id: 1, note: "x" })).code).toBe("conflict");
  expect(errorOf(() => deleteEntry(db, claude, { id: 99 })).code).toBe("not_found");
  expect(errorOf(() => restoreEntry(db, claude, { id: 99 })).code).toBe("not_found");
});

test("silinmiş kayıtta ileti, yapılmak istenen işe göre yol gösterir", () => {
  const db = withTwo();
  deleteEntry(db, claude, { id: 1 });
  expect(errorOf(() => deleteEntry(db, claude, { id: 1 })).message).toBe(
    "id silinmemiş bir kayıt olmalı; bu kayıt zaten silinmiş, gelen: 1",
  );
  expect(errorOf(() => updateEntry(db, claude, { id: 1, note: "x" })).message).toBe(
    "id silinmemiş bir kayıt olmalı; önce geri getirilmeli, gelen: 1",
  );
});

test("aynı client_request_id ile yinelenen silme ilk sonucu döndürür", () => {
  const db = withTwo();
  const context = { ...claude, client_request_id: "sil-1" };
  const first = deleteEntry(db, context, { id: 1 });
  expect(deleteEntry(db, context, { id: 1 })).toEqual(first);
  expect(errorOf(() => restoreEntry(db, context, { id: 1 })).code).toBe("conflict");
});
