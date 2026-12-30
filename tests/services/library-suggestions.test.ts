/** Sık yenen serbest kaydı sunucu fark eder: son 30 günün en az 3 ayrı gününde yazılmış ve kütüphanede olmayan ad. */
import { beforeEach, expect, test } from "vitest";
import { ASSISTANTS } from "../../src/server/assistants.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { deleteFood } from "../../src/server/services/food-writes.ts";
import type { Actor } from "../../src/server/services/write.ts";
import { addUser, openTestUser } from "../database.ts";
import { saveFood } from "../foods.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./helpers.ts";

const claude = { actor: "claude" as const, now: new Date("2026-12-19T12:00:00Z") };
const TODAY = "2026-12-19";

let me: UserDb;
beforeEach(async () => {
  me = await openTestUser();
});
const eat = async (name: string, ...days: string[]) =>
  (await createEntries(me, claude, { entries: days.map((day) => freeEntry({ name, eaten_at: day })) })).save_to_library;

test("üçüncü ayrı günde önerilir; ikinci günde ve aynı günün üçüncü kaydında önerilmez", async () => {
  expect(await eat("Acılı makarna", "2026-12-17")).toBeUndefined();
  expect(await eat("Acılı makarna", "2026-12-18")).toBeUndefined();
  // Aynı günde üç kez: kayıt sayılmaz, gün sayılır.
  expect(await eat("Acılı makarna", "2026-12-18", "2026-12-18")).toBeUndefined();
  expect(await eat("Acılı makarna", TODAY)).toEqual([{ entry_id: 5, name: "Acılı makarna", days: 3 }]);
  expect(await eat("Başka yemek", TODAY)).toBeUndefined();
});

test("öneri bağlı her asistanadır, siteden yazana verilmez", async () => {
  await eat("Acılı makarna", "2026-12-17", "2026-12-18", TODAY);
  const again = async (actor: Actor) => (await createEntries(me, { ...claude, actor }, { entries: [freeEntry({ name: "Acılı makarna", eaten_at: TODAY })] })).save_to_library;
  for (const { key } of ASSISTANTS) expect(await again(key), key).toMatchObject([{ name: "Acılı makarna" }]);
  expect(await again("manual")).toBeUndefined();
});

test("adlar sözcük kümesi olarak karşılaştırılır, benzerlik aranmaz", async () => {
  await eat("Acılı makarna", "2026-12-17");
  await eat("makarna, ACILI", "2026-12-18");
  expect(await eat("Acılı makarna büyük", TODAY)).toBeUndefined();
  expect(await eat("Makarna (acili)", TODAY)).toEqual([{ entry_id: 4, name: "Makarna (acili)", days: 3 }]);
});

test("pencere bugün dahil 30 gündür", async () => {
  // 20 Kasım, 19 Aralık'la birlikte 30. gündür; 19 Kasım 31.
  await eat("Çorba", "2026-11-19", "2026-12-18");
  expect(await eat("Çorba", TODAY)).toBeUndefined();
  expect(await eat("Çorba", "2026-11-20")).toEqual([{ entry_id: 4, name: "Çorba", days: 3 }]);
  // İleri günlere yazılan plan henüz yenmemiştir.
  expect(await eat("Mantı", TODAY, "2026-12-20", "2026-12-21")).toBeUndefined();
});

test("silinen kayıt ve kütüphaneden girilen kayıt sayılmaz", async () => {
  await eat("Poğaça", "2026-12-16", "2026-12-17");
  await deleteEntry(me, claude, { id: 1 });
  expect(await eat("Poğaça", TODAY)).toBeUndefined();

  await eat("Kabak çekirdeği", "2026-12-16");
  await saveFood(me, claude, PUMPKIN_SEEDS);
  const days = ["2026-12-16", "2026-12-17", "2026-12-18"];
  const { save_to_library } = await createEntries(me, claude, { entries: days.map((eaten_at) => libraryEntry({ eaten_at })) });
  expect(save_to_library).toBeUndefined();

  // Yiyeceğin adı değişince eski ad kütüphanede kalmaz; o adla kütüphaneden girilenler yine serbest sayılmaz.
  await saveFood(me, claude, { id: 1, name: "Çekirdek içi", aliases: [] });
  expect(await eat("Kabak çekirdeği", TODAY)).toBeUndefined();
});

test("kütüphanede adı, eş adı ya da markasıyla adı olan önerilmez; çıkarılmış yiyecek de önerilmez", async () => {
  const days = ["2026-12-17", "2026-12-18", TODAY];
  const { id } = await saveFood(me, claude, { ...PUMPKIN_SEEDS, name: "Kraker", brand: "Örnek", aliases: ["tuzlu bisküvi"] }).then(({ food }) => food);
  for (const removed of [false, true]) {
    if (removed) await deleteFood(me, claude, { id });
    for (const name of ["kraker", "Bisküvi, tuzlu", "Örnek kraker"]) expect(await eat(name, ...days), name).toBeUndefined();
  }
  expect(await eat("Peynirli kraker", ...days)).toEqual([{ entry_id: 21, name: "Peynirli kraker", days: 3 }]);
});

test("bir ad bir kez, son kaydıyla önerilir; en sık yenen başta, en çok 10", async () => {
  const days = ["2026-12-16", "2026-12-17", "2026-12-18", TODAY];
  const entries = [
    ...days.slice(1).flatMap((eaten_at) => Array.from({ length: 24 }, (_, index) => freeEntry({ name: `Yemek ${index}`, eaten_at }))),
    ...days.map((eaten_at) => freeEntry({ name: "Çay", eaten_at })),
  ];
  const { save_to_library = [] } = await createEntries(me, claude, { entries });
  expect(save_to_library).toHaveLength(10);
  expect(save_to_library.slice(0, 2)).toEqual([
    { entry_id: 76, name: "Çay", days: 4 },
    { entry_id: 49, name: "Yemek 0", days: 3 },
  ]);
});

test("harfi olmayan adlar birbirinin aynısı sayılmaz", async () => {
  expect(await eat("🍜", "2026-12-17", "2026-12-18")).toBeUndefined();
  expect(await eat("☕", TODAY)).toBeUndefined();
});

test("başkasının kayıtları sayılmaz, başkasının kütüphanesi öneriyi durdurmaz", async () => {
  const other = await addUser(me.db, "komsu");
  const days = (dates: string[]) => ({ entries: dates.map((eaten_at) => freeEntry({ name: "Çorba", eaten_at })) });
  await createEntries(other, claude, days(["2026-12-16", "2026-12-17", "2026-12-18"]));
  await saveFood(other, claude, { ...PUMPKIN_SEEDS, name: "Mantı" });
  expect(await eat("Çorba", TODAY)).toBeUndefined();
  expect(await eat("Mantı", "2026-12-17", "2026-12-18", TODAY)).toHaveLength(1);
});

test("aynı istek yeniden gelince aynı öneriyi verir; siteden girilen kayıtta öneri yoktur ama günü sayılır", async () => {
  const entry = (eaten_at: string) => ({ entries: [freeEntry({ name: "Çorba", eaten_at })] });
  await createEntries(me, { ...claude, actor: "manual" }, entry("2026-12-17"));
  await createEntries(me, { ...claude, actor: "manual" }, entry("2026-12-18"));
  expect(await createEntries(me, { ...claude, actor: "manual" }, entry("2026-12-16"))).not.toHaveProperty("save_to_library");
  const context = { ...claude, client_request_id: "bir" };
  const first = await createEntries(me, context, entry(TODAY));
  expect(first.save_to_library).toEqual([{ entry_id: 4, name: "Çorba", days: 4 }]);
  expect(await createEntries(me, context, entry(TODAY))).toEqual(first);
});
