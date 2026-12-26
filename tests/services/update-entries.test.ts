/** Toplu düzeltme: ya hepsi ya hiçbiri. Tek düzeltmenin kuralları update-entry.test.ts'tedir; ikisi aynı kodu kullanır. */
import { expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, deleteEntry, listEntries, updateEntries, updateEntry } from "../../src/server/services/entries.ts";
import { deleteFood } from "../../src/server/services/food-writes.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { addUser, openTestUser } from "../database.ts";
import { queriesDuring } from "../neighbor.ts";
import { entriesById, errorOf, foodsById, freeEntry, libraryEntry, problemsOf, PUMPKIN_SEEDS } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const claude = { actor: "claude" as const };
const all = async (me: UserDb) => (await listEntries(me, { include_deleted: true, limit: 200 })).entries;

/** 1 kütüphaneden (80 g), 2 ve 3 serbest, 4 silinmiş. */
async function start() {
  const me = await openTestUser();
  await saveFood(me, claude, PUMPKIN_SEEDS);
  await createEntries(me, claude, {
    entries: [
      libraryEntry({ eaten_at: "2026-12-19T13:00:00+03:00" }),
      freeEntry({ eaten_at: "2026-12-19T14:00:00+03:00", grams: 300, note: "evde", nutrients: { energy: 180, iron: 2 } }),
      freeEntry({ name: "Ayran" }),
      freeEntry({ name: "Silinen" }),
    ],
  });
  await deleteEntry(me, claude, { id: 4 });
  return me;
}

test("her kayıt kendi alanlarıyla değişir, ötekinin değeri karışmaz; yanıt verilen sıradadır", async () => {
  const me = await start();
  const before = await entriesById(me, [1, 2, 3]);
  const { entries, warnings, day_summaries } = await updateEntries(me, claude, {
    entries: [
      { id: 3, name: 'Tuzlu "ayran" \\ 🥛', quantity_text: "1 bardak", meal: "dinner" },
      { id: 1, grams: 50, grams_basis: "with_shell", eaten_at: "2026-12-18T13:00:00+03:00" },
      { id: 2, note: null, eaten_at: "2026-12-19", confidence: "low", source: "photo_estimate", nutrients: { iron: null, fiber: 2.3 } },
    ],
  });
  expect(entries.map(({ id }) => id)).toEqual([3, 1, 2]);
  const after = await entriesById(me, [1, 2, 3]);
  expect(after).toEqual([
    {
      ...before[0], grams: 50, grams_basis: "with_shell", edible_grams: 35, day: "2026-12-18", eaten_at: "2026-12-18T13:00:00+03:00",
      nutrients: { energy: expect.closeTo(200.9), protein: expect.closeTo(10.5), fat: expect.closeTo(17.15), magnesium: expect.closeTo(192.5), sodium: expect.closeTo(6.3) },
    },
    { ...before[1], note: null, eaten_at: null, confidence: "low", source: "photo_estimate", nutrients: { energy: 180, fiber: 2.3 } },
    { ...before[2], name: 'Tuzlu "ayran" \\ 🥛', quantity_text: "1 bardak", meal: "dinner" },
  ]);
  expect(warnings).toEqual([]);
  expect(day_summaries).toEqual([await getSummary(me, { date: "2026-12-18" }), await getSummary(me, { date: "2026-12-19" })]);
  // Geçmişte her kaydın kendi satırı vardır.
  expect((await listChanges(me)).changes.slice(0, 3).reverse()).toMatchObject(
    [3, 1, 2].map((id) => ({ action: "update", entity_id: String(id), before: before[id - 1], after: after[id - 1] })),
  );
});

test("biri bozuksa hiçbiri değişmez, geçmişe satır düşmez; bütün sorunlar sırasıyla birlikte döner", async () => {
  const me = await start();
  const before = await all(me);
  const changes = await listChanges(me);
  const error = await errorOf(() =>
    updateEntries(me, { ...claude, client_request_id: "toplu" }, {
      entries: [
        { id: 1, note: "geçerli" },
        { id: 99, note: "x" },
        { id: 4, note: "x" },
        { id: 2, grams_basis: "with_shell", nutrients: { kalori: 1 }, day: "2026-12-25" },
        { id: 1, meal: "dinner" },
      ],
    }),
  );
  expect(error.code).toBe("invalid_input");
  expect(error.problems.map(({ position, field, message }) => [position, field, message.startsWith(`${position}. kayıt: `)])).toEqual([
    [2, "id", true],
    [3, "id", true],
    [4, "nutrients.kalori", true],
    [4, "grams_basis", true],
    [4, "day", true],
    [5, "id", true],
  ]);
  expect(error.problems[5]?.expected).toContain("listede bir kez geçmeli");
  expect(await all(me)).toEqual(before);
  expect(await listChanges(me)).toEqual(changes);
  // İstek kimliği harcanmaz: düzeltilmiş istek aynı kimlikle gelebilir.
  await updateEntries(me, { ...claude, client_request_id: "toplu" }, { entries: [{ id: 1, note: "geçerli" }] });
  expect((await entriesById(me, [1]))[0]?.note).toBe("geçerli");
});

test("sorunların hepsi aynı türdense hata o türdendir", async () => {
  const me = await start();
  const codeOf = async (...ids: number[]) => (await errorOf(() => updateEntries(me, claude, { entries: ids.map((id) => ({ id, note: "x" })) }))).code;
  expect([await codeOf(98, 1, 99), await codeOf(1, 4), await codeOf(4, 99)]).toEqual(["not_found", "conflict", "invalid_input"]);
});

test.each([
  ["boş liste", [], { position: null, field: "entries", expected: "1 ile 100 arasında düzeltme içeren liste olmalı" }],
  ["101 düzeltme", Array.from({ length: 101 }, (_, index) => ({ id: index + 1, note: "x" })), { position: null, field: "entries" }],
  ["yalnızca id", [{ id: 1, note: "x" }, { id: 2 }], { position: 2, field: "girdi", expected: "id dışında en az bir alan içermeli" }],
  ["nesne olmayan eleman", [{ id: 1, note: "x" }, 5], { position: null, field: "entries.1", expected: "nesne olmalı" }],
  ["değiştirilemeyen alan", [{ id: 1, note: "x", food_id: 2 }], { position: 1, field: "food_id" }],
])("%s reddedilir", async (_name, entries, problem) => {
  const me = await start();
  expect(await problemsOf(() => updateEntries(me, claude, { entries: entries as never }))).toMatchObject([problem]);
});

test("aynı kimlikle ikinci kez gelen liste yeniden yazmaz ve ilk yanıtı alır", async () => {
  const me = await start();
  const context = { ...claude, client_request_id: "duzelt" };
  const input = { entries: [{ id: 1, note: "a" }, { id: 2, note: "b" }] };
  const first = await updateEntries(me, context, input);
  await updateEntry(me, claude, { id: 1, note: "sonra" });
  expect(await updateEntries(me, context, input)).toEqual(first);
  expect((await entriesById(me, [1]))[0]?.note).toBe("sonra");
  expect((await errorOf(() => updateEntries(me, context, { entries: input.entries.slice(0, 1) }))).code).toBe("conflict");
});

test("uyarı kaçıncı düzeltmede olduğunu söyler, düzeltmeden önce de olan uyarı yinelenmez", async () => {
  const me = await start();
  const { warnings } = await updateEntries(me, claude, {
    entries: [{ id: 1, note: "x" }, { id: 2, grams: 200 }, { id: 3, nutrients: { energy: 3500 } }],
  });
  expect(warnings).toMatchObject([
    { code: "nutrients_unchanged", position: 2, message: expect.stringMatching(/^2\. kayıt: gram değişti/) },
    { code: "high_energy", position: 3, message: expect.stringMatching(/^3\. kayıt: /) },
  ]);
  expect((await updateEntries(me, claude, { entries: [{ id: 2, note: "y" }, { id: 3, note: "x" }] })).warnings).toEqual([]);
});

test("yarım kalmış emoji yazmayı düşürmez", async () => {
  const me = await start();
  await updateEntries(me, claude, { entries: [{ id: 1, note: "yarım \ud83e" }] });
  expect((await entriesById(me, [1]))[0]?.note).toBe("yarım \ufffd");
});

test("başkasının kaydı listede olmayan bir numara gibidir ve hiçbiri yazılmaz", async () => {
  const me = await start();
  const other = await addUser(me.db, "oteki");
  await createEntries(other, claude, { entries: [freeEntry({ name: "Ötekinin" })] });
  const [foreign] = (await listEntries(other)).entries;
  const attempt = (id: number) => problemsOf(() => updateEntries(me, claude, { entries: [{ id: 1, note: "x" }, { id, note: "x" }] }));
  const seen = await attempt(foreign!.id);
  expect(JSON.stringify(seen)).toBe(JSON.stringify(await attempt(9999)).replaceAll("9999", String(foreign!.id)));
  expect((await entriesById(me, [1]))[0]?.note).toBeNull();
  expect((await listEntries(other)).entries).toEqual([foreign]);
});

test("sorgu sayısı ne düzeltilen kayıtla ne de günle artar; en son üç gün özetlenir, kalanların tarihi söylenir", async () => {
  const me = await openTestUser();
  await saveFood(me, claude, PUMPKIN_SEEDS);
  await createEntries(me, claude, { entries: Array.from({ length: 100 }, () => libraryEntry()) });
  const count = async (length: number, grams: number) =>
    (await queriesDuring(() => updateEntries(me, claude, { entries: Array.from({ length }, (_, index) => ({ id: index + 1, grams })) }))).length;
  const [one, hundred] = [await count(1, 90), await count(100, 95)];
  expect(hundred).toBe(one);

  const spread = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, eaten_at: new Date(Date.UTC(2026, 8, 1 + index)).toISOString().slice(0, 10) }));
  let result: Awaited<ReturnType<typeof updateEntries>> | undefined;
  const queries = await queriesDuring(async () => (result = await updateEntries(me, claude, { entries: spread })));
  expect(queries.length).toBeLessThan(60);
  expect(result?.day_summaries.map(({ date_from }) => date_from)).toEqual(["2026-12-08", "2026-12-09", "2026-12-19"]);
  expect(result?.days_without_summary).toEqual(spread.slice(0, 98).map(({ eaten_at }) => eaten_at));
});

test("kimlik 2,1 milyarı aşınca da kayıt ve yiyecek düzelir, çıkarılır", async () => {
  const me = await openTestUser();
  // `integer`in sınırı 2.147.483.647'dir; sütunlar ve toplu düzeltme `bigint`tir.
  await me.db.$client.query("select setval(oid, 3000000000, false) from pg_class where relkind = 'S' and relnamespace = 'public'::regnamespace");
  const id = 3_000_000_000;
  expect((await saveFood(me, claude, PUMPKIN_SEEDS)).food.id).toBe(id);
  await createEntries(me, claude, { entries: [libraryEntry({ food_id: id }), freeEntry({ name: "Ayran" })] });

  await updateEntries(me, claude, { entries: [{ id, grams: 40 }, { id: id + 1, name: "Ayran, büyük" }] });
  expect(await entriesById(me, [id, id + 1])).toMatchObject([{ id, food_id: id, grams: 40 }, { id: id + 1, name: "Ayran, büyük" }]);

  await saveFood(me, claude, { id, name: "Kabak çekirdeği, tuzlu" });
  expect(await foodsById(me, [id])).toMatchObject([{ id, name: "Kabak çekirdeği, tuzlu", nutrients_per_100g: PUMPKIN_SEEDS.nutrients_per_100g }]);
  await deleteFood(me, claude, { id });
  expect((await foodsById(me, [id]))[0]?.deleted_at).not.toBeNull();
});
