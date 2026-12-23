import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openDatabase } from "../src/server/db/client.ts";
import { createEntries } from "../src/server/services/entries.ts";
import { listNutrients } from "../src/server/services/nutrients.ts";
import { getProfile, updateProfile } from "../src/server/services/profile.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { getTargets, setTargets } from "../src/server/services/targets.ts";
import { THREE_ENTRIES } from "./services/helpers.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "follow-test-"));
});
afterEach(() => {
  rmSync(folder, { recursive: true });
});

/** Göçleri verilen etikete kadar (o dahil) uygulanmış bir veritabanı. */
function migratedUpTo(path: string, lastTag: string) {
  const migrations = join(folder, "drizzle");
  cpSync("drizzle", migrations, { recursive: true });
  const journalPath = join(migrations, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.filter((entry) => entry.tag <= lastTag);
  writeFileSync(journalPath, JSON.stringify(journal));
  const sqlite = new Database(path);
  migrate(drizzle(sqlite), { migrationsFolder: migrations });
  return sqlite;
}

/** Yalnızca Parça 1'in göçü uygulanmış, içinde kullanıcı ve passkey olan bir veritabanı dosyası. */
function createPartOneDatabase(path: string) {
  const sqlite = migratedUpTo(path, "0000_auth");
  sqlite.exec(`
    insert into user (id, name, email) values ('owner', 'Sahip', 'owner@localhost');
    insert into passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
      values ('p1', 'anahtar', 'owner', 'kimlik', 0, 'multiDevice', 1);
  `);
  const tables = sqlite.prepare("select name from sqlite_master where type = 'table'").pluck().all();
  sqlite.close();
  return tables;
}

test("Parça 1'in veritabanı üzerine göç uygulanır, passkey ve kullanıcı kalır", async () => {
  const path = join(folder, "app.db");
  expect(createPartOneDatabase(path)).not.toContain("entries");
  const { db, sqlite } = openDatabase(path);
  expect(sqlite.prepare("select user_id, public_key from passkey").all()).toEqual([
    { user_id: "owner", public_key: "anahtar" },
  ]);
  expect(await listNutrients(db)).toHaveLength(24);
  const { day_summaries } = await createEntries(db, { actor: "claude" }, { entries: THREE_ENTRIES });
  expect(day_summaries[0]?.nutrients[0]).toMatchObject({ key: "energy", total: 1095 });
  sqlite.close();
});

test("ikinci açılışta tohum çoğalmaz; değiştirilmiş hedef, profil ve kayıtlar kalır", async () => {
  const path = join(folder, "app.db");
  const manual = { actor: "manual" as const };
  const first = openDatabase(path);
  // Biri tohum satırının kendisini, öteki yeni bir tarihten itibaren hedefi değiştirir.
  await setTargets(first.db, manual, {
    targets: [
      { nutrient_key: "iron", amount: 18, type: "min", valid_from: "2000-01-01" },
      { nutrient_key: "sodium", amount: 1500, type: "max", valid_from: "2026-12-01" },
    ],
  });
  await updateProfile(first.db, manual, { day_start: "05:00" });
  await createEntries(first.db, manual, { entries: THREE_ENTRIES });
  const read = async ({ db, sqlite }: typeof first) => ({
    rows: ["nutrients", "targets", "profile"].map((table) => sqlite.prepare(`select count(*) from ${table}`).pluck().get()),
    targets: await getTargets(db, { date: "2026-12-19" }),
    profile: await getProfile(db),
    summary: await getSummary(db, { date: "2026-12-19" }),
  });
  const before = await read(first);
  first.sqlite.close();

  const second = openDatabase(path);
  expect(await read(second)).toEqual(before);
  expect(before.rows).toEqual([24, 18, 1]);
  const amount = (key: string) => before.targets.targets.find((item) => item.key === key)?.target?.amount;
  expect([amount("iron"), amount("sodium")]).toEqual([18, 1500]);
  second.sqlite.close();
});

test("Parça 4a'nın veritabanında ondalık sayıları gelir, saklanan değerler tam hassasiyetle kalır", async () => {
  const path = join(folder, "app.db");
  const old = migratedUpTo(path, "0007_entries");
  old.exec(`
    insert into nutrients (key, name, unit, "group", sort_order) values
      ('energy', 'Kalori', 'kcal', 'macro', 10), ('vitamin_b6', 'B6', 'mg', 'brain', 200),
      ('iodine', 'İyot', 'mcg', 'mineral', 300);
    insert into entries (day, meal, name, source, confidence, created_by)
      values ('2026-12-19', 'lunch', 'Çorba', 'general_estimate', 'low', 'claude');
    insert into entry_nutrients (entry_id, nutrient_key, amount) values
      (1, 'energy', 1982.44), (1, 'vitamin_b6', 0.4567), (1, 'iodine', 12.345);
  `);
  old.close();

  const { db, sqlite } = openDatabase(path);
  const decimals = Object.fromEntries((await listNutrients(db)).map(({ key, decimals }) => [key, decimals]));
  // Tohumdaki besinler kendi değerini alır; elle eklenmiş besin varsayılanı (1) taşır.
  expect(decimals).toMatchObject({ energy: 0, vitamin_b6: 2, iodine: 1, vitamin_b12: 1, protein: 0 });
  expect(sqlite.prepare("select nutrient_key, amount from entry_nutrients order by nutrient_key").all()).toEqual([
    { nutrient_key: "energy", amount: 1982.44 },
    { nutrient_key: "iodine", amount: 12.345 },
    { nutrient_key: "vitamin_b6", amount: 0.4567 },
  ]);
  const total = async (key: string) => (await getSummary(db, { date: "2026-12-19" })).nutrients.find((item) => item.key === key)?.total;
  expect([await total("energy"), await total("vitamin_b6"), await total("iodine")]).toEqual([1982, 0.46, 12.3]);
  sqlite.close();
});
