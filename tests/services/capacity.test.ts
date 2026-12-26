/** Hesap başına toplam miktar. */
import { expect, test } from "vitest";
import { CAPACITY } from "../../src/server/services/capacity.ts";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { searchFoods } from "../../src/server/services/foods.ts";
import { addUser, openTestUser } from "../database.ts";
import { errorOf, freeEntry, PUMPKIN_SEEDS } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const claude = { actor: "claude" as const };

test("kayıt tavanı: son yer kullanılır, sonrası yazılmaz; silinen de sayılır, başka hesap etkilenmez", async () => {
  const me = await openTestUser({ max: 3 });
  const other = await addUser(me.db, "oteki");
  await me.db.$client.query(
    `insert into entries (user_id, day, meal, name, source, confidence, created_by, deleted_at)
     select $1, '2020-01-01', 'lunch', 'Dolgu', 'label', 'high', 'claude', now() from generate_series(1, $2::int)`,
    [me.userId, CAPACITY.entries - 2],
  );
  const { code, problems } = await errorOf(() => createEntries(me, claude, { entries: [freeEntry(), freeEntry(), freeEntry()] }));
  expect(code).toBe("conflict");
  expect(problems.map(({ message }) => message)).toEqual([
    "entries için yer kalmadı: hesap başına en çok 50000 kayıt tutulabilir, gelen: 3",
  ]);
  // İki yer var, aynı anda üç istek geliyor.
  const results = await Promise.allSettled([1, 2, 3].map(() => createEntries(me, claude, { entries: [freeEntry()] })));
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(2);
  expect((await listEntries(me)).total).toBe(2);
  await createEntries(other, claude, { entries: [freeEntry()] });
});

test("yiyecek tavanı: kütüphaneden çıkarılan da sayılır", async () => {
  const me = await openTestUser();
  await me.db.$client.query(
    "insert into foods (user_id, name, aliases, source, verified, deleted_at) select $1, 'Dolgu ' || i, '[]', 'label', false, case when i <= 100 then now() end from generate_series(1, $2::int) i",
    [me.userId, CAPACITY.foods - 1],
  );
  await saveFood(me, claude, PUMPKIN_SEEDS);
  const { problems } = await errorOf(() => saveFood(me, claude, PUMPKIN_SEEDS));
  expect(problems[0]?.message).toBe("foods için yer kalmadı: hesap başına en çok 5000 yiyecek tutulabilir, gelen: 1");
  expect((await searchFoods(me)).total).toBe(CAPACITY.foods - 100);
});
