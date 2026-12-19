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

/** Yalnızca Parça 1'in göçü uygulanmış, içinde kullanıcı ve passkey olan bir veritabanı dosyası. */
function createPartOneDatabase(path: string) {
  const migrations = join(folder, "drizzle");
  cpSync("drizzle", migrations, { recursive: true });
  const journalPath = join(migrations, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
  journal.entries = journal.entries.filter((entry) => entry.tag === "0000_auth");
  writeFileSync(journalPath, JSON.stringify(journal));

  const sqlite = new Database(path);
  migrate(drizzle(sqlite), { migrationsFolder: migrations });
  sqlite.exec(`
    insert into user (id, name, email) values ('owner', 'Sahip', 'owner@localhost');
    insert into passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up)
      values ('p1', 'anahtar', 'owner', 'kimlik', 0, 'multiDevice', 1);
  `);
  const tables = sqlite.prepare("select name from sqlite_master where type = 'table'").pluck().all();
  sqlite.close();
  return tables;
}

test("Parça 1'in veritabanı üzerine göç uygulanır, passkey ve kullanıcı kalır", () => {
  const path = join(folder, "app.db");
  expect(createPartOneDatabase(path)).not.toContain("entries");
  const { db, sqlite } = openDatabase(path);
  expect(sqlite.prepare("select user_id, public_key from passkey").all()).toEqual([
    { user_id: "owner", public_key: "anahtar" },
  ]);
  expect(listNutrients(db)).toHaveLength(24);
  const { day_summaries } = createEntries(db, { actor: "claude" }, { entries: THREE_ENTRIES });
  expect(day_summaries[0]?.nutrients[0]).toMatchObject({ key: "energy", total: 1095 });
  sqlite.close();
});

test("ikinci açılışta tohum çoğalmaz; değiştirilmiş hedef, profil ve kayıtlar kalır", () => {
  const path = join(folder, "app.db");
  const manual = { actor: "manual" as const };
  const first = openDatabase(path);
  // Biri tohum satırının kendisini, öteki yeni bir tarihten itibaren hedefi değiştirir.
  setTargets(first.db, manual, {
    targets: [
      { nutrient_key: "iron", amount: 18, type: "min", valid_from: "2000-01-01" },
      { nutrient_key: "sodium", amount: 1500, type: "max", valid_from: "2026-12-01" },
    ],
  });
  updateProfile(first.db, manual, { day_start: "05:00" });
  createEntries(first.db, manual, { entries: THREE_ENTRIES });
  const read = ({ db, sqlite }: typeof first) => ({
    rows: ["nutrients", "targets", "profile"].map((table) => sqlite.prepare(`select count(*) from ${table}`).pluck().get()),
    targets: getTargets(db, { date: "2026-12-19" }),
    profile: getProfile(db),
    summary: getSummary(db, { date: "2026-12-19" }),
  });
  const before = read(first);
  first.sqlite.close();

  const second = openDatabase(path);
  expect(read(second)).toEqual(before);
  expect(before.rows).toEqual([24, 18, 1]);
  const amount = (key: string) => before.targets.targets.find((item) => item.key === key)?.target?.amount;
  expect([amount("iron"), amount("sodium")]).toEqual([18, 1500]);
  second.sqlite.close();
});
