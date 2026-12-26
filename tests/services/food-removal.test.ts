/** Kütüphaneden çıkarma: yiyecek gözden kalkar, ondan yapılmış kayıtlar olduğu gibi kalır. */
import { beforeEach, expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, updateEntry } from "../../src/server/services/entries.ts";
import { exportData } from "../../src/server/services/export.ts";
import { deleteFood, restoreFood } from "../../src/server/services/food-writes.ts";
import { searchFoods } from "../../src/server/services/foods.ts";
import { getHistory, listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { openTestUser } from "../database.ts";
import { entriesById, errorOf, foodsById, freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const claude = { actor: "claude" as const };
const sen = { actor: "manual" as const, now: new Date("2026-12-19T12:00:00Z") };

let me: UserDb;
beforeEach(async () => {
  me = await openTestUser();
  await saveFood(me, claude, PUMPKIN_SEEDS);
  await saveFood(me, claude, { ...PUMPKIN_SEEDS, name: "Ayran", aliases: [] });
});
const names = async (query?: string) => (await searchFoods(me, { query })).foods.map(({ name }) => name);

test("çıkarılan yiyecek aramada yok, eski kaydı ve günün toplamı aynı; geri getirilince aramada", async () => {
  await createEntries(me, claude, { entries: [libraryEntry()] });
  const day = () => getSummary(me, { date: "2026-12-19" });
  const before = { entry: await entriesById(me, [1]), day: await day() };

  const { food } = await deleteFood(me, sen, { id: 1 });
  expect(food).toMatchObject({ id: 1, name: "Kabak çekirdeği", deleted_at: "2026-12-19T12:00:00.000Z" });
  expect(await foodsById(me, [1])).toEqual([food]);
  expect(await names()).toEqual(["Ayran"]);
  expect(await names("kabak çekirdeği")).toEqual([]);
  expect((await searchFoods(me)).total).toBe(1);
  expect({ entry: await entriesById(me, [1]), day: await day() }).toEqual(before);

  expect((await restoreFood(me, sen, { id: 1 })).food).toEqual({ ...food, deleted_at: null });
  expect(await names("kabak çekirdeği")).toEqual(["Kabak çekirdeği"]);
  expect({ entry: await entriesById(me, [1]), day: await day() }).toEqual(before);
});

test("çıkarılan yiyecekten yeni kayıt girilemez, kendisi düzeltilemez; eski kaydının gramı ve porsiyonu düzeltilir", async () => {
  await createEntries(me, claude, { entries: [libraryEntry()] });
  await deleteFood(me, sen, { id: 1 });
  const refused = await errorOf(() => createEntries(me, claude, { entries: [freeEntry(), libraryEntry()] }));
  expect(refused).toMatchObject({
    code: "invalid_input",
    problems: [{ position: 2, field: "food_id", received: 1, expected: expect.stringMatching(/^kütüphanede duran bir yiyecek olmalı/) }],
  });
  expect(await errorOf(() => saveFood(me, claude, { id: 1, verified: true }))).toMatchObject({ code: "conflict", problems: [{ field: "id", received: 1 }] });

  expect((await updateEntry(me, sen, { id: 1, grams: 50 })).entry).toMatchObject({ grams: 50, nutrients: { energy: 287 } });
  expect((await updateEntry(me, sen, { id: 1, portions: 2 })).entry).toMatchObject({ grams: 60, food_id: 1 });
});

test("iki kez çıkarmak ve kütüphanede duranı geri getirmek çelişkidir; olmayan yiyecek bulunamaz", async () => {
  expect(await errorOf(() => restoreFood(me, sen, { id: 1 }))).toMatchObject({ code: "conflict" });
  await deleteFood(me, sen, { id: 1 });
  expect(await errorOf(() => deleteFood(me, sen, { id: 1 }))).toMatchObject({ code: "conflict" });
  for (const act of [deleteFood, restoreFood]) {
    expect(await errorOf(() => act(me, sen, { id: 99 }))).toMatchObject({ code: "not_found", message: "id var olan bir yiyecek olmalı, gelen: 99" });
  }
  expect((await listChanges(me)).changes.map(({ action }) => action)).toEqual(["delete", "create", "create"]);
});

test("geçmişe silme ve geri getirme olarak düşer; çıkarılma zamanı orada görünmez", async () => {
  await deleteFood(me, sen, { id: 1 });
  await restoreFood(me, claude, { id: 1 });
  const { changes } = await getHistory(me, { limit: 2 });
  expect(changes).toMatchObject([
    { entity: "food", action: "restore", actor: "claude", subject: { name: "Kabak çekirdeği" }, changed: [] },
    { entity: "food", action: "delete", actor: "manual", subject: { name: "Kabak çekirdeği" }, changed: [] },
  ]);
  expect(JSON.stringify(changes)).not.toContain("deleted_at");
});

test("indirilen dosyada çıkarılmış yiyecek de deleted_at ile bulunur", async () => {
  await deleteFood(me, sen, { id: 1 });
  const { parts } = await exportData(me);
  const file = JSON.parse(Buffer.concat(parts).toString());
  expect(file.foods).toMatchObject([
    { id: 1, name: "Kabak çekirdeği", deleted_at: "2026-12-19T12:00:00.000Z" },
    { id: 2, name: "Ayran", deleted_at: null },
  ]);
  expect(file.notes.find((note: string) => note.startsWith("foods:"))).toContain("deleted_at");
});
