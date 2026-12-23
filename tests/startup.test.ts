/** Boş veritabanında açılış: göç ve tohum. Bu testler kendi veritabanlarını açar, şablondan kopyalamaz. */
import { expect, onTestFinished, test } from "vitest";
import { openPool, prepareDatabase } from "../src/server/db/client.ts";
import { createEntries } from "../src/server/services/entries.ts";
import { updateProfile } from "../src/server/services/profile.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { setTargets } from "../src/server/services/targets.ts";
import { contentsOf } from "./database.ts";
import { createDatabase, databaseUrl } from "./postgres.ts";
import { THREE_ENTRIES } from "./services/helpers.ts";

const manual = { actor: "manual" } as const;

async function emptyDatabase(suffix: string) {
  const name = `follow_test_startup_${suffix}`;
  await createDatabase(name);
  const db = openPool(databaseUrl(name));
  onTestFinished(() => db.$client.end());
  const count = async (table: string) => (await db.$client.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n;
  return { url: databaseUrl(name), db, count };
}

test("boş veritabanında ilk açılış göçleri ve tohumu çalıştırır; ikinci açılış hiçbir şeyi değiştirmez", async () => {
  const { url, db, count } = await emptyDatabase("twice");
  await prepareDatabase(url);
  expect([await count("nutrients"), await count("targets"), await count("profile")]).toEqual([24, 17, 1]);
  // Biri tohum satırının kendisini, öteki yeni bir tarihten itibaren hedefi değiştirir.
  await setTargets(db, manual, {
    targets: [
      { nutrient_key: "iron", amount: 18, type: "min", valid_from: "2000-01-01" },
      { nutrient_key: "sodium", amount: 1500, type: "max", valid_from: "2026-12-01" },
    ],
  });
  await updateProfile(db, manual, { day_start: "05:00" });
  await createEntries(db, manual, { entries: THREE_ENTRIES });
  await db.$client.query("update nutrients set sort_order = 5 where key = 'iron'");
  const migrations = await count("drizzle.__drizzle_migrations");
  const before = await contentsOf(db);

  await prepareDatabase(url);
  expect(await contentsOf(db)).toEqual(before);
  expect(await count("drizzle.__drizzle_migrations")).toBe(migrations);
  expect((await getSummary(db, { date: "2026-12-19" })).nutrients.find(({ key }) => key === "sodium")).toMatchObject({
    total: 2460,
    target: { amount: 1500 },
  });
});

test("aynı anda açılan süreçlerde göç ve tohum bir kez çalışır, hiçbiri hata almaz", async () => {
  const { url, count } = await emptyDatabase("together");
  await Promise.all(Array.from({ length: 4 }, () => prepareDatabase(url)));
  expect([await count("nutrients"), await count("targets"), await count("profile")]).toEqual([24, 17, 1]);
  expect(await count("drizzle.__drizzle_migrations")).toBe(1);
});
