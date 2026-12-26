/** Aynı anda gelen istekler: kilit, tekrar güvenliği, havuzun dolması ve tutarlı okuma. */
import pg from "pg";
import { expect, onTestFinished, test, vi } from "vitest";
import { profile } from "../src/server/db/nutrition-schema.ts";
import { mine, type UserDb, writeAs } from "../src/server/db/user.ts";
import { createEntries, listEntries, updateEntry } from "../src/server/services/entries.ts";
import { ServiceError } from "../src/server/services/errors.ts";
import { exportData } from "../src/server/services/export.ts";
import { searchFoods } from "../src/server/services/foods.ts";
import { getHistory, listChanges } from "../src/server/services/history.ts";
import { getMeta } from "../src/server/services/meta.ts";
import { getProfile, updateProfile } from "../src/server/services/profile.ts";
import { getSeries } from "../src/server/services/series.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { getTargetHistory, getTargets, setTargets } from "../src/server/services/targets.ts";
import { addUser, contentsOf, openTestUser } from "./database.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./services/helpers.ts";
import { saveFood } from "./foods.ts";

const claude = (client_request_id?: string) => ({ actor: "claude" as const, client_request_id });
const times = <Result>(count: number, run: (index: number) => Promise<Result>) => Promise.all(Array.from({ length: count }, (_, index) => run(index)));

test("aynı istek aynı anda birçok kez gelince tek kayıt oluşur, hepsi aynı yanıtı alır", async () => {
  const me = await openTestUser({ max: 6 });
  const responses = await times(6, () => createEntries(me, claude("istek-1"), { entries: [freeEntry()] }));
  for (const response of responses) expect(response).toEqual(responses[0]);
  expect((await listEntries(me)).total).toBe(1);
  expect((await listChanges(me)).changes).toHaveLength(1);
});

test("aynı kimlik aynı anda iki ayrı içerikle gelirse biri yazılır, öteki çakışma hatası alır", async () => {
  const me = await openTestUser({ max: 4 });
  const results = await Promise.allSettled(["A", "B"].map((name) => createEntries(me, claude("istek-1"), { entries: [freeEntry({ name })] })));
  expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
  const failed = results.find((result) => result.status === "rejected");
  expect(failed?.reason).toBeInstanceOf(ServiceError);
  expect(failed?.reason).toMatchObject({ code: "conflict" });
  expect((await listEntries(me)).total).toBe(1);
});

test("aynı kaydı aynı anda düzelten istekler sıraya girer: her değişikliğin öncesi, bir öncekinin sonrasıdır", async () => {
  const me = await openTestUser({ max: 6 });
  await createEntries(me, claude(), { entries: [freeEntry()] });
  await times(6, (index) => updateEntry(me, claude(), { id: 1, note: `not ${index}` }));
  const changes = (await listChanges(me)).changes.reverse();
  expect(changes).toHaveLength(7);
  for (const [index, change] of changes.slice(1).entries()) expect(change.before).toEqual(changes[index]?.after);
  expect((await listEntries(me)).entries[0]?.note).toBe((changes.at(-1)?.after as { note: string }).note);
});

test("kullanıcının yazmaları birbirini bekler, başka kullanıcınınkini ve okumaları bekletmez", async () => {
  const me = await openTestUser({ max: 4 });
  const other = await addUser(me.db, "oteki");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let locked = () => {};
  const ready = new Promise<void>((resolve) => (locked = resolve));
  const holder = writeAs(me, async (user) => {
    await user.tx.select({ time_zone: profile.time_zone }).from(profile).where(mine(profile, user)).for("update");
    locked();
    await held;
  });
  await ready;
  let finished = false;
  const waiting = updateProfile(me, claude(), { weight_kg: 80 }).then(() => (finished = true));
  expect((await updateProfile(other, claude(), { weight_kg: 60 })).weight_kg).toBe(60);
  expect((await getProfile(me)).weight_kg).toBeNull();
  expect(finished).toBe(false);
  release();
  await Promise.all([holder, waiting]);
  expect((await getProfile(me)).weight_kg).toBe(80);
});

test("bağlantı sayısından çok eş zamanlı istek kilitlenmeden biter, bağlantıların hepsi geri verilir", async () => {
  const me = await openTestUser({ max: 2 });
  const people = [me, await addUser(me.db, "oteki"), await addUser(me.db, "ucuncu")];
  const started = performance.now();
  await times(20, async (index) => {
    for (const person of people) {
      await Promise.all([
        createEntries(person, claude(`k-${index}`), { entries: [freeEntry({ name: `${index}` })] }),
        getSummary(person),
        updateProfile(person, claude(), { weight_kg: 50 + index }),
      ]);
    }
  });
  expect(performance.now() - started).toBeLessThan(5_000);
  for (const person of people) expect((await listEntries(person)).total).toBe(20);
  const { totalCount, idleCount, waitingCount } = me.db.$client;
  expect([totalCount - idleCount, waitingCount]).toEqual([0, 0]);
}, 15_000);

test("işlemin ortasında çıkan veritabanı hatası hiçbir şey bırakmaz ve sıradaki isteği bozmaz", async () => {
  const me = await openTestUser();
  await me.db.$client.query("create function patla() returns trigger language plpgsql as $$ begin raise exception 'patladı'; end $$");
  await me.db.$client.query("create trigger patla before insert on audit_log for each row execute function patla()");
  onTestFinished(async () => void (await me.db.$client.query("drop function if exists patla cascade")));
  const before = await contentsOf(me.db);
  await expect(createEntries(me, claude("istek-1"), { entries: [freeEntry(), freeEntry()] })).rejects.toThrow();
  await expect(setTargets(me, claude("istek-2"), { targets: [{ nutrient_key: "iron", amount: 1, type: "min", valid_from: "2026-12-19" }] })).rejects.toThrow();
  expect(await contentsOf(me.db)).toEqual(before);
  await me.db.$client.query("drop trigger patla on audit_log");
  expect((await createEntries(me, claude("istek-1"), { entries: [freeEntry()] })).entries).toHaveLength(1);
});

/**
 * Okumanın her sorgusundan sonra başka bir bağlantıdan her şeyi değiştiren bir yazma yapar. Yanıt ya bütünüyle yazmadan
 * öncekine ya bütünüyle sonrakine eşit olmalıdır; ikisinin karışımı hiçbir anda doğru olmamış bir yanıttır.
 */
const READS: [name: string, read: (me: UserDb) => Promise<unknown>][] = [
  ["getSummary", (me) => getSummary(me, { date: "2026-12-19", period: "week" })],
  ["getSeries", (me) => getSeries(me, { date_from: "2026-12-18", date_to: "2026-12-19" })],
  ["listEntries", (me) => listEntries(me, { include_deleted: true })],
  ["searchFoods", (me) => searchFoods(me)],
  ["getTargets", (me) => getTargets(me)],
  ["getTargetHistory", (me) => getTargetHistory(me, { nutrient_key: "energy" })],
  ["getHistory", (me) => getHistory(me)],
  ["getMeta", (me) => getMeta(me, new Date())],
  ["exportData", async (me) => JSON.parse(Buffer.concat((await exportData(me)).parts).toString())],
];

test.each(READS)("%s: araya giren yazma yanıtı ikiye bölmez", async (_name, read) => {
  const me = await openTestUser({ max: 4 });
  await saveFood(me, claude(), PUMPKIN_SEEDS);
  await saveFood(me, claude(), { ...PUMPKIN_SEEDS, name: "Ayçekirdeği" });
  await createEntries(me, claude(), { entries: [freeEntry(), libraryEntry()] });
  let round = 0;
  const changeAll = async () => {
    round += 1;
    await updateEntry(me, claude(), { id: 1, name: `Çorba ${round}`, eaten_at: round % 2 ? "2026-12-18" : "2026-12-19", nutrients: { energy: 100 * round } });
    await saveFood(me, claude(), { id: 1, nutrients_per_100g: { energy: 10 * round } });
    await createEntries(me, claude(), { entries: [libraryEntry({ food_id: 2 })] });
    await setTargets(me, claude(), { targets: [{ nutrient_key: "energy", amount: 2000 + round, type: "min", valid_from: "2026-12-19" }] });
    await updateProfile(me, claude(), { time_zone: round % 2 ? "Pacific/Auckland" : "Europe/Istanbul" });
  };

  const query = pg.Client.prototype.query as (...args: any[]) => any;
  /** Okumanın kaçıncı sorgusundan sonra yazılacağı; o kadar sorgu yoksa okuma bitmiştir. */
  const readWithWriteAfter = async (position: number) => {
    let count = 0;
    let writing = false;
    const spy = vi.spyOn(pg.Client.prototype, "query").mockImplementation(async function (this: pg.Client, ...args: any[]) {
      const result = await query.apply(this, args);
      const text = typeof args[0] === "string" ? args[0] : args[0].text;
      if (!writing && text.startsWith("select") && ++count === position) {
        writing = true;
        await changeAll();
        writing = false;
      }
      return result;
    } as never);
    try {
      return { response: await read(me), written: count >= position };
    } finally {
      spy.mockRestore();
    }
  };
  let position = 1;
  for (; ; position += 1) {
    const before = await read(me);
    const { response, written } = await readWithWriteAfter(position);
    if (!written) break;
    const after = await read(me);
    expect(after).not.toEqual(before);
    expect([before, after]).toContainEqual(response);
  }
  expect(position).toBeGreaterThan(1);
});
