/** Yayındaki veritabanı doludur ve yedeği yoktur: Parça 6b'nin göçü yalnızca boş bir sütun ekler, hiçbir satıra dokunmaz. */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { expect, onTestFinished, test } from "vitest";
import { type Db, openPool, prepareDatabase } from "../src/server/db/client.ts";
import { seedDatabase } from "../src/server/db/seed.ts";
import { deleteFood } from "../src/server/services/food-writes.ts";
import { searchFoods } from "../src/server/services/foods.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { addUser } from "./database.ts";
import { createDatabase, databaseUrl, dropDatabase } from "./postgres.ts";

/** Yayındaki sürümün (6a) göçleri: 0000-0005. */
const RELEASED = 6;

async function migrateToReleased(db: Db) {
  const folder = mkdtempSync(join(tmpdir(), "follow-goc-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
  cpSync("drizzle", folder, { recursive: true });
  const path = join(folder, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(path, "utf8")) as { entries: unknown[] };
  writeFileSync(path, JSON.stringify({ ...journal, entries: journal.entries.slice(0, RELEASED) }));
  await migrate(db, { migrationsFolder: folder });
}

/** Her tablonun her satırı, o an var olan sütunlarıyla. */
async function allRows(db: Db) {
  const { rows: tables } = await db.$client.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public' order by 1");
  const contents: Record<string, Record<string, unknown>[]> = {};
  for (const { name } of tables) {
    const { rows } = await db.$client.query<{ row: Record<string, unknown> }>(`select to_jsonb(t) as row from "${name}" t order by t::text`);
    contents[name] = rows.map(({ row }) => row);
  }
  return contents;
}

test("dolu bir 6a veritabanında göç hiçbir satırı değiştirmez, yalnızca foods'a boş deleted_at ekler", async () => {
  const name = "follow_test_goc_6b";
  await dropDatabase(name);
  await createDatabase(name);
  const db = openPool(databaseUrl(name));
  onTestFinished(() => db.$client.end());
  await migrateToReleased(db);
  await seedDatabase(db);
  for (const id of ["ben", "komsu"]) await addUser(db, id);
  await db.$client.query(`
    insert into foods (user_id, name, brand, aliases, edible_ratio, default_portion_g, source, verified)
      select u.id, 'Yiyecek ' || i, case when i % 2 = 0 then 'Marka' end, '["öteki  ad"]', 0.7, i / 3.0, 'label', i % 2 = 0 from "user" u, generate_series(1, 50) i;
    insert into food_nutrients select f.id, n.key, f.id / 7.0 from foods f, nutrients n where n.key in ('energy', 'iron');
    insert into entries (user_id, day, eaten_at, meal, food_id, name, grams, grams_basis, edible_grams, edible_ratio, source, confidence, note, created_by, deleted_at)
      select f.user_id, date '2026-12-01' + (f.id % 20)::int, '2026-12-01T10:00:00+03:00', 'lunch', f.id, f.name, 80, 'with_shell', 56, 0.7, 'label', 'high', 'not', 'claude',
        case when f.id % 5 = 0 then now() end
      from foods f, generate_series(1, 4);
    insert into entry_nutrients select e.id, 'energy', e.id / 7.0 from entries e;
    insert into audit_log (user_id, at, actor, entity, entity_id, action, after) select user_id, now(), 'claude', 'food', id::text, 'create', '{"b": 1, "a":  2}' from foods;
  `);
  const before = await allRows(db);
  expect([before.foods, before.entries, before.audit_log].map((rows) => rows?.length)).toEqual([100, 400, 100]);
  expect(before.foods?.[0]).not.toHaveProperty("deleted_at");
  const me = { db, userId: "ben" };
  const day = await getSummary(me, { date: "2026-12-05" });

  await prepareDatabase(databaseUrl(name));
  const after = await allRows(db);
  expect(after).toEqual({ ...before, foods: before.foods?.map((food) => ({ ...food, deleted_at: null })) });

  // Yeni kod eski satırlarla çalışır.
  expect(await getSummary(me, { date: "2026-12-05" })).toEqual(day);
  expect((await searchFoods(me)).total).toBe(50);
  await deleteFood(me, { actor: "manual" }, { id: 1 });
  expect((await searchFoods(me)).total).toBe(49);
});
