import { expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { openTestUser } from "../database.ts";
import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { entriesById, errorOf, freeEntry } from "./helpers.ts";

const claude = { actor: "claude" as const };
const manual = { actor: "manual" as const };
const energyOn = async (me: UserDb) =>
  (await getSummary(me, { date: "2026-12-19" })).nutrients[0]?.total;

const withTwo = async () => {
  const me = await openTestUser();
  await createEntries(me, claude, {
    entries: [freeEntry({ nutrients: { energy: 100 }, confidence: "low" }), freeEntry({ nutrients: { energy: 40 } })],
  });
  return me;
};

test("silinen kayıt özetten düşer, geri getirilince döner; geçmişte kimin yaptığı görünür", async () => {
  const me = await withTwo();
  const [original] = await entriesById(me, [1]);
  const now = new Date("2026-12-19T20:00:00Z");

  const deleted = await deleteEntry(me, { ...manual, now }, { id: 1 });
  expect(deleted.entry.deleted_at).toBe("2026-12-19T20:00:00.000Z");
  expect(deleted.day_summaries).toEqual([await getSummary(me, { date: "2026-12-19" })]);
  expect(deleted.day_summaries[0]).toMatchObject({
    entry_count: 1,
    logged_days: 1,
    low_confidence_energy: { amount: 0, percent: 0 },
  });
  expect(await energyOn(me)).toBe(40);

  const restored = await restoreEntry(me, { ...claude, now }, { id: 1 });
  expect(restored.entry).toEqual({ ...original, precise_nutrients: original?.nutrients });
  expect(restored.day_summaries[0]?.entry_count).toBe(2);
  expect(await energyOn(me)).toBe(140);

  expect((await listChanges(me, { entity: "entry", entity_id: "1" })).changes).toMatchObject([
    { action: "restore", actor: "claude", before: { deleted_at: now.toISOString() }, after: { deleted_at: null } },
    { action: "delete", actor: "manual", at: now.toISOString(), before: { deleted_at: null }, after: original && { name: original.name } },
    { action: "create", actor: "claude" },
  ]);
});

test("bütün kayıtları silinen gün kayıtlı gün sayılmaz", async () => {
  const me = await withTwo();
  await createEntries(me, claude, { entries: [freeEntry({ eaten_at: "2026-12-18", nutrients: { energy: 900 } })] });
  await deleteEntry(me, claude, { id: 3 });
  expect(await getSummary(me, { period: "week", date: "2026-12-19" })).toMatchObject({ logged_days: 1, entry_count: 2 });
});

test("silinmiş kayıt yeniden silinemez ve düzeltilemez, silinmemiş kayıt geri getirilemez", async () => {
  const me = await withTwo();
  expect((await errorOf(() => restoreEntry(me, claude, { id: 1 }))).code).toBe("conflict");
  await deleteEntry(me, claude, { id: 1 });
  expect((await errorOf(() => deleteEntry(me, claude, { id: 1 }))).code).toBe("conflict");
  expect((await errorOf(() => updateEntry(me, claude, { id: 1, note: "x" }))).code).toBe("conflict");
  expect((await errorOf(() => deleteEntry(me, claude, { id: 99 }))).code).toBe("not_found");
  expect((await errorOf(() => restoreEntry(me, claude, { id: 99 }))).code).toBe("not_found");
});

test("silinmiş kayıtta ileti, yapılmak istenen işe göre yol gösterir", async () => {
  const me = await withTwo();
  await deleteEntry(me, claude, { id: 1 });
  expect((await errorOf(() => deleteEntry(me, claude, { id: 1 }))).message).toBe(
    "id silinmemiş bir kayıt olmalı; bu kayıt zaten silinmiş, gelen: 1",
  );
  expect((await errorOf(() => updateEntry(me, claude, { id: 1, note: "x" }))).message).toBe(
    "id silinmemiş bir kayıt olmalı; önce geri getirilmeli, gelen: 1",
  );
});

test("aynı client_request_id ile yinelenen silme ilk sonucu döndürür", async () => {
  const me = await withTwo();
  const context = { ...claude, client_request_id: "sil-1" };
  const first = await deleteEntry(me, context, { id: 1 });
  expect(await deleteEntry(me, context, { id: 1 })).toEqual(first);
  expect((await errorOf(() => restoreEntry(me, context, { id: 1 }))).code).toBe("conflict");
});
