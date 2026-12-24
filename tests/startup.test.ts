/** Boş veritabanında açılış: göç ve tohum. Bu testler kendi veritabanlarını açar, şablondan kopyalamaz. */
import { readdirSync } from "node:fs";
import { expect, onTestFinished, test } from "vitest";
import { openPool, prepareDatabase } from "../src/server/db/client.ts";
import { createEntries } from "../src/server/services/entries.ts";
import { updateProfile } from "../src/server/services/profile.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { setTargets } from "../src/server/services/targets.ts";
import { addUser, contentsOf } from "./database.ts";
import { startApp } from "./helpers.ts";
import { createDatabase, databaseUrl } from "./postgres.ts";
import { THREE_ENTRIES } from "./services/helpers.ts";

const MIGRATIONS = readdirSync("drizzle").filter((file) => file.endsWith(".sql")).length;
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
  expect([await count("nutrients"), await count("targets"), await count("profile")]).toEqual([24, 0, 0]);
  const me = await addUser(db, "ben");
  expect([await count("targets"), await count("profile")]).toEqual([17, 1]);
  // Biri başlangıç hedefinin kendisini, öteki yeni bir tarihten itibaren hedefi değiştirir.
  await setTargets(me, manual, {
    targets: [
      { nutrient_key: "iron", amount: 18, type: "min", valid_from: "2000-01-01" },
      { nutrient_key: "sodium", amount: 1500, type: "max", valid_from: "2026-12-01" },
    ],
  });
  await updateProfile(me, manual, { day_start: "05:00" });
  await createEntries(me, manual, { entries: THREE_ENTRIES });
  await db.$client.query("update nutrients set sort_order = 5 where key = 'iron'");
  const migrations = await count("drizzle.__drizzle_migrations");
  const before = await contentsOf(db);

  await prepareDatabase(url);
  expect(await contentsOf(db)).toEqual(before);
  expect(await count("drizzle.__drizzle_migrations")).toBe(migrations);
  expect((await getSummary(me, { date: "2026-12-19" })).nutrients.find(({ key }) => key === "sodium")).toMatchObject({
    total: 2460,
    target: { amount: 1500 },
  });
});

test("açılış 30 günden eski istek kayıtlarını siler: artık yazmayan kullanıcınınki de kalmaz", async () => {
  const { url, db } = await emptyDatabase("old_requests");
  await prepareDatabase(url);
  const me = await addUser(db, "ben");
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  for (const days of [29, 31]) await updateProfile(me, { ...manual, client_request_id: `${days}`, now: daysAgo(days) }, { weight_kg: days + 50 });
  await prepareDatabase(url);
  const { rows } = await db.$client.query("select client_request_id as id from client_requests");
  expect(rows).toEqual([{ id: "29" }]);
});

test("süresi dolan oturum, ağ adresiyle birlikte silinir: açılışta ve herhangi birinin girişinde; süreni durur", async () => {
  const app = await startApp();
  const left = async () => (await app.db.$client.query("select id from session where id like 'eski%' or id like 'yeni%' order by id")).rows.map(({ id }) => id);
  const put = (id: string, minutes: number) =>
    app.db.$client.query("insert into session (id, token, user_id, expires_at, updated_at, ip_address) values ($1, $1, 'ben', $2, now(), '203.0.113.7')", [
      id,
      new Date(Date.now() + minutes * 60_000).toISOString(),
    ]);
  await app.signIn();
  await put("eski", -1);
  await put("yeni", 1);
  await app.signIn("komsu");
  expect(await left()).toEqual(["yeni"]);

  await put("eski-2", -1);
  await prepareDatabase(databaseUrl((await app.db.$client.query("select current_database() as name")).rows[0].name));
  expect(await left()).toEqual(["yeni"]);
});

test("aynı anda açılan süreçlerde göç ve tohum bir kez çalışır, hiçbiri hata almaz", async () => {
  const { url, count } = await emptyDatabase("together");
  await Promise.all(Array.from({ length: 4 }, () => prepareDatabase(url)));
  expect(await count("nutrients")).toBe(24);
  expect(await count("drizzle.__drizzle_migrations")).toBe(MIGRATIONS);
});
