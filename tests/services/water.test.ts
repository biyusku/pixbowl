import { beforeEach, describe, expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, deleteEntry, listEntries, updateEntries, updateEntry } from "../../src/server/services/entries.ts";
import { exportData } from "../../src/server/services/export.ts";
import { getHistory, listChanges } from "../../src/server/services/history.ts";
import { getSeries } from "../../src/server/services/series.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { upsertFoods } from "../../src/server/services/food-writes.ts";
import { searchFoods } from "../../src/server/services/foods.ts";
import { deleteWater, logWater, restoreWater } from "../../src/server/services/water.ts";
import { addUser, contentsOf, openTestDatabase, openTestUser } from "../database.ts";
import { addNeighbor, NEIGHBOR_DRINKS } from "../neighbor.ts";
import { entriesById, errorOf, foodsById, freeEntry, libraryEntry, problemsOf } from "./helpers.ts";

// 19 Aralık 2026 Cumartesi, 20:30 (İstanbul).
const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const claude = { actor: "claude" as const, now: NOW };
const manual = { actor: "manual" as const, now: NOW };

let me: UserDb;
beforeEach(async () => {
  me = await openTestUser();
});

type Drinks = NonNullable<Parameters<typeof logWater>[2]["drinks"]>;
const drink = (drinks: Drinks, context: typeof claude | typeof manual = manual) => logWater(me, context, { drinks });
const summaryOf = (date = TODAY, period: "day" | "week" | "month" = "day") => getSummary(me, { date, period }, NOW);
const waterOf = async (date = TODAY, period: "day" | "week" | "month" = "day") => (await summaryOf(date, period)).nutrients.find(({ key }) => key === "water")!;
const eat = (day: string, energy: number) => createEntries(me, claude, { entries: [freeEntry({ eaten_at: day, nutrients: { energy } })] });
/** 6b'de yazılmış, içinde su değeri olan kayıt. Servis artık böylesini yazmaz. */
async function eatWithOldWater(day: string, ml: number) {
  const { entries } = await eat(day, 100);
  await me.db.$client.query("insert into entry_nutrients values ($1, 'water', $2)", [entries[0]!.id, ml]);
}

describe("ekleme", () => {
  test("yalnızca miktar verilirse su şimdi içilmiştir; yanıt günün toplamını ve kayıtlarını verir", async () => {
    const result = await drink([{ amount_ml: 250 }]);
    const row = { id: 1, day: TODAY, drunk_at: NOW.toISOString(), amount_ml: 250, created_by: "manual", deleted_at: null };
    expect(result).toEqual({
      added: [row],
      removed: [],
      days: [
        {
          date: TODAY,
          nutrient: { key: "water", unit: "ml", total: 250, daily_average: 250, target: null, target_percent: null, status: null, met_range: null },
          drinks: [row],
          next_amount_ml: 250,
        },
      ],
      warnings: [],
    });
  });

  test("gün yemekteki gibi belirlenir: 03:30'da içilen önceki güne, saatsiz verilen o güne yazılır", async () => {
    const { added } = await drink([
      { amount_ml: 200, drunk_at: "2026-12-19T03:30:00+03:00" },
      { amount_ml: 210, drunk_at: "2026-12-19T04:00:00+03:00" },
      { amount_ml: 220, drunk_at: "2026-12-17" },
      { amount_ml: 230, day: "2026-12-16" },
      { amount_ml: 240, drunk_at: "2026-12-19T03:30:00+03:00", day: "2026-12-19" },
    ]);
    expect(added.map(({ amount_ml, day, drunk_at }) => [amount_ml, day, drunk_at])).toEqual([
      [200, "2026-12-18", "2026-12-19T03:30:00+03:00"],
      [210, "2026-12-19", "2026-12-19T04:00:00+03:00"],
      [220, "2026-12-17", null],
      [230, "2026-12-16", null],
      [240, "2026-12-19", "2026-12-19T03:30:00+03:00"],
    ]);
  });

  test("gün sınırından önce eklenen su da önceki gündedir", async () => {
    const { days } = await logWater(me, { actor: "manual", now: new Date("2026-12-19T00:30:00Z") }, { drinks: [{ amount_ml: 250 }] });
    expect(days.map(({ date }) => date)).toEqual(["2026-12-18"]);
  });

  test("günün kayıtları saat sırasındadır, saatsiz olan sonda", async () => {
    await drink([
      { amount_ml: 1, drunk_at: TODAY },
      { amount_ml: 2, drunk_at: "2026-12-19T16:00:00+03:00" },
      { amount_ml: 3, drunk_at: "2026-12-19T09:00:00+00:00" },
      { amount_ml: 4, drunk_at: "2026-12-19T08:00:00+03:00" },
    ]);
    expect((await summaryOf()).water?.drinks.map(({ amount_ml }) => amount_ml)).toEqual([4, 3, 2, 1]);
  });

  test("miktar 1 ile 5.000 arasında tam sayıdır; bütün sorunlar yeriyle birlikte söylenir, hiçbiri yazılmaz", async () => {
    await drink([{ amount_ml: 1 }, { amount_ml: 5000 }]);
    const before = await contentsOf(me.db);
    expect((await problemsOf(() => drink([{ amount_ml: 0 }, { amount_ml: 250 }, { amount_ml: 5001 }, { amount_ml: 250.5 }]))).map(({ message }) => message)).toEqual([
      "1. kayıt: amount_ml 1 ile 5000 arasında tam sayı olmalı, gelen: 0",
      "3. kayıt: amount_ml 1 ile 5000 arasında tam sayı olmalı, gelen: 5001",
      "4. kayıt: amount_ml 1 ile 5000 arasında tam sayı olmalı, gelen: 250.5",
    ]);
    const problems = await problemsOf(() =>
      logWater(me, claude, {
        drinks: [{ amount_ml: 250 }, { amount_ml: 250, drunk_at: "2206-12-19" }, { amount_ml: 250, drunk_at: "2026-12-19T12:00:00+03:00", day: "2026-12-16" }],
        remove: [1, 99, 1],
      }),
    );
    expect(problems.map(({ position, field, received }) => [position, field, received])).toEqual([
      [2, "drunk_at", "2206-12-19"], [3, "day", "2026-12-16"], [2, "remove", 99], [3, "remove", 1],
    ]);
    expect(problems[1]?.message).toContain("içildiği takvim gününden");
    expect(await contentsOf(me.db)).toEqual(before);
  });

  test("ne ekleme ne silme varsa istek reddedilir", async () => {
    expect((await problemsOf(() => logWater(me, claude, {}))).map(({ message }) => message)).toEqual(["drinks ya da remove verilmeli, gelen: yok"]);
    for (const input of [{ drinks: [] }, { remove: [] }, { drinks: Array.from({ length: 21 }, () => ({ amount_ml: 1 })) }]) {
      expect((await errorOf(() => logWater(me, claude, input))).code).toBe("invalid_input");
    }
  });

  test("ileri ve çok eski gün yazılır ama uyarır", async () => {
    const { warnings } = await drink([{ amount_ml: 250 }, { amount_ml: 250, day: "2026-12-21" }, { amount_ml: 250, drunk_at: "2026-01-01" }]);
    expect(warnings).toEqual([
      { code: "future_day", position: 2, field: "drunk_at", received: "2026-12-21", message: "2. kayıt: kayıt ileri bir güne yazıldı: 2026-12-21, bugün: 2026-12-19" },
      { code: "old_day", position: 3, field: "drunk_at", received: "2026-01-01", message: "3. kayıt: kayıt altı aydan eski bir güne yazıldı: 2026-01-01, bugün: 2026-12-19" },
    ]);
  });

  test("aynı kimlikli istek ikinci kez yazmaz, ilk yanıtı verir", async () => {
    const context = { ...manual, client_request_id: "dokunuş-1" };
    const first = await logWater(me, context, { drinks: [{ amount_ml: 250 }] });
    expect(await logWater(me, context, { drinks: [{ amount_ml: 250 }] })).toEqual(first);
    expect((await waterOf()).total).toBe(250);
    expect((await errorOf(() => logWater(me, context, { drinks: [{ amount_ml: 300 }] }))).code).toBe("conflict");
  });
});

describe("silme ve geri getirme", () => {
  test("eklemek ve silmek tek istekte olur; yanıt etkilenen her günü verir", async () => {
    await drink([{ amount_ml: 200 }, { amount_ml: 300, day: "2026-12-18" }]);
    const { added, removed, days } = await logWater(me, claude, { drinks: [{ amount_ml: 330 }], remove: [1, 2] });
    expect(added.map(({ id }) => id)).toEqual([3]);
    expect(removed.map(({ id, deleted_at }) => [id, deleted_at])).toEqual([[1, NOW.toISOString()], [2, NOW.toISOString()]]);
    expect(days.map(({ date, nutrient, drinks }) => [date, nutrient.total, drinks.map(({ id }) => id)])).toEqual([["2026-12-18", null, []], [TODAY, 330, [3]]]);
  });

  test("silinen düşer, geri getirilen döner; ikinci kez silinmez, silinmemiş geri getirilmez", async () => {
    await drink([{ amount_ml: 200 }, { amount_ml: 300 }]);
    expect((await deleteWater(me, manual, { id: 1 })).days[0]).toMatchObject({ date: TODAY, nutrient: { total: 300 }, drinks: [{ id: 2 }] });
    expect(await problemsOf(() => deleteWater(me, manual, { id: 1 }))).toMatchObject([{ position: null, field: "id", received: 1 }]);
    expect((await errorOf(() => logWater(me, claude, { remove: [1] }))).code).toBe("conflict");
    expect((await restoreWater(me, manual, { id: 1 })).days[0]?.nutrient.total).toBe(500);
    expect((await errorOf(() => restoreWater(me, manual, { id: 1 }))).code).toBe("conflict");
    expect((await errorOf(() => restoreWater(me, manual, { id: 99 }))).code).toBe("not_found");
  });

  test("başkasının suyu olmayan suyla birebir aynı yanıtı alır ve değişmez", async () => {
    const db = await openTestDatabase();
    await addNeighbor(db);
    const other = await addUser(db, "oteki");
    const before = await contentsOf(db);
    for (const run of [
      (id: number) => deleteWater(other, manual, { id }),
      (id: number) => restoreWater(other, manual, { id }),
      (id: number) => logWater(other, claude, { drinks: [{ amount_ml: 250 }], remove: [id] }),
    ]) {
      const missing = await errorOf(() => run(5555));
      expect(missing.code).toBe("not_found");
      for (const id of NEIGHBOR_DRINKS) {
        const theirs = await errorOf(() => run(id));
        expect([theirs.code, JSON.stringify(theirs.problems).replaceAll(String(id), "5555")]).toEqual([missing.code, JSON.stringify(missing.problems)]);
      }
    }
    expect(await contentsOf(db)).toEqual(before);
    expect((await getSummary(other, { date: TODAY }, NOW)).water).toEqual({ drinks: [], next_amount_ml: 250 });
  });
});

test("düğmenin miktarı siteden en son eklenendir: silinen ve Claude'un yazdığı sayılmaz", async () => {
  const next = async () => (await summaryOf()).water?.next_amount_ml;
  expect(await next()).toBe(250);
  await drink([{ amount_ml: 330 }]);
  // Başka bir güne eklenen de kişinin son miktarıdır.
  const { added } = await drink([{ amount_ml: 500, day: "2026-12-10" }]);
  await drink([{ amount_ml: 200 }], claude);
  expect(await next()).toBe(500);
  expect((await deleteWater(me, manual, { id: added[0]!.id })).days[0]?.next_amount_ml).toBe(330);
  expect(await next()).toBe(330);
});

describe("toplam", () => {
  test("su yazılmamış günde bilinmiyordur, sıfır değildir; hedefle karşılaştırılır ve hiçbir zaman eksik değildir", async () => {
    await setTargets(me, manual, { targets: [{ nutrient_key: "water", amount: 2000, type: "min", valid_from: "2026-12-01" }] });
    expect(await waterOf()).toMatchObject({ total: null, daily_average: null, target_percent: null, status: null });
    await eat(TODAY, 500);
    await eat(TODAY, 300);
    const { days } = await drink([{ amount_ml: 750 }, { amount_ml: 500 }]);
    const water = await waterOf();
    expect(water).toMatchObject({ total: 1250, daily_average: 1250, target_percent: 63, entries_with_data: 2 });
    expect(water).toMatchObject(days[0]!.nutrient);
  });

  test("yalnızca su yazılan gün kayıtlı gün sayılmaz; su ortalaması su yazılan günlere bölünür", async () => {
    await eat("2026-12-15", 2000);
    await eat("2026-12-16", 1000);
    const without = await summaryOf(TODAY, "week");
    await drink([{ amount_ml: 1000, day: "2026-12-16" }, { amount_ml: 500, day: "2026-12-17" }, { amount_ml: 600, day: "2026-12-17" }, { amount_ml: 300, day: "2026-12-18" }]);
    const week = await summaryOf(TODAY, "week");
    const rest = ({ nutrients, ...summary }: typeof week) => ({ ...summary, nutrients: nutrients.filter(({ key }) => key !== "water") });
    expect(rest(week)).toEqual(rest(without));
    expect(week).toMatchObject({ logged_days: 2, entry_count: 2, water: null });
    expect(await waterOf(TODAY, "week")).toMatchObject({ total: 2400, daily_average: 800, entries_with_data: 2 });

    const day = await summaryOf("2026-12-17");
    expect(day).toMatchObject({ logged_days: 0, entry_count: 0, meals: [] });
    expect(day.nutrients.filter(({ total }) => total !== null).map(({ key }) => key)).toEqual(["water"]);

    const { days } = await getSeries(me, { date_from: "2026-12-14", date_to: "2026-12-20", nutrient_keys: ["energy", "water"] });
    expect(days.map(({ entry_count, values }) => [entry_count, ...values.map(({ total }) => total)])).toEqual([
      [0, null, null], [1, 2000, null], [1, 1000, 1000], [0, null, 1100], [0, null, 300], [0, null, null], [0, null, null],
    ]);
  });

  test("silinen su haftanın toplamından ve günlerinden de düşer", async () => {
    await drink([{ amount_ml: 1000, day: "2026-12-16" }, { amount_ml: 500, day: "2026-12-17" }]);
    await deleteWater(me, manual, { id: 1 });
    expect(await waterOf(TODAY, "week")).toMatchObject({ total: 500, daily_average: 500 });
    const { days } = await getSeries(me, { date_from: "2026-12-16", date_to: "2026-12-17", nutrient_keys: ["water"] });
    expect(days.map(({ values }) => values[0]?.total)).toEqual([null, 500]);
  });

  test("kayıtlarda kalmış eski su değeri toplanmaz", async () => {
    await eatWithOldWater(TODAY, 900);
    expect(await waterOf()).toMatchObject({ total: null, entries_with_data: 1 });
    await drink([{ amount_ml: 250 }]);
    expect((await waterOf()).total).toBe(250);
    expect((await waterOf(TODAY, "week")).total).toBe(250);
    const { days } = await getSeries(me, { date_from: TODAY, date_to: TODAY, nutrient_keys: ["water"] });
    expect(days[0]?.values[0]?.total).toBe(250);
  });
});

test("geçmiş suyu adı, miktarı, günü ve saatiyle söyler", async () => {
  await drink([{ amount_ml: 250, drunk_at: "2026-12-19T03:10:00+03:00" }]);
  await deleteWater(me, claude, { id: 1 });
  await restoreWater(me, manual, { id: 1 });
  const { changes } = await getHistory(me, {}, NOW);
  expect(changes.map(({ actor, action }) => [actor, action])).toEqual([["manual", "restore"], ["claude", "delete"], ["manual", "create"]]);
  for (const change of changes) {
    expect(change).toMatchObject({ entity: "water", subject: { name: "Su", unit: "ml", day: "2026-12-18" }, changed: [] });
    expect(change.values).toEqual([{ field: "amount_ml", value: 250 }, { field: "day", value: "2026-12-18" }, { field: "time", value: "03:10" }]);
  }
  expect((await listChanges(me, { entity: "water", entity_id: "1" })).changes).toHaveLength(3);
});

test("yanlışın düzeltilmesi geçmişe iki satır yazar: eklenen ve silinen", async () => {
  await drink([{ amount_ml: 500 }]);
  await logWater(me, claude, { remove: [1], drinks: [{ amount_ml: 250 }] });
  const { changes } = await getHistory(me, {}, NOW);
  expect(changes.map(({ actor, action, values }) => [actor, action, values[0]?.value])).toEqual([["claude", "delete", 500], ["claude", "create", 250], ["manual", "create", 500]]);
});

test("eski su değeri taşıyan kayıt silinince geçmiş onu kaydın besini diye göstermez", async () => {
  await eatWithOldWater(TODAY, 900);
  await deleteEntry(me, manual, { id: 1 });
  const [deleted] = (await getHistory(me, {}, NOW)).changes;
  expect(deleted!.values.map(({ field }) => field).filter((field) => field.startsWith("nutrients."))).toEqual(["nutrients.energy"]);
});

test("aynı numaralı kaydın günü suyunkine, suyunki kaydınkine karışmaz", async () => {
  await eat("2026-12-10", 100);
  await drink([{ amount_ml: 250 }]);
  expect((await getHistory(me, {}, NOW)).changes.map(({ entity, subject }) => [entity, subject.day])).toEqual([["water", TODAY], ["entry", "2026-12-10"]]);
});

test("indirilen dosyada silinmiş su da vardır, kayıttaki eski su değeri de durur", async () => {
  await eatWithOldWater(TODAY, 900);
  await drink([{ amount_ml: 250, day: TODAY }, { amount_ml: 300, drunk_at: "2026-12-18T10:00:00+03:00" }]);
  await deleteWater(me, manual, { id: 1 });
  const data = JSON.parse(Buffer.concat((await exportData(me, { now: NOW })).parts).toString()) as any;
  expect(data.water).toEqual([
    { id: 2, day: "2026-12-18", drunk_at: "2026-12-18T10:00:00+03:00", amount_ml: 300, created_by: "manual", deleted_at: null },
    { id: 1, day: TODAY, drunk_at: null, amount_ml: 250, created_by: "manual", deleted_at: NOW.toISOString() },
  ]);
  expect(data.entries[0].nutrients.water).toBe(900);
  expect(data.units.amount_ml).toBe("ml");
  expect(data.notes.join(" ")).toContain("water: içilen su");
});

describe("kayıtlarda ve yiyeceklerde su", () => {
  const FOOD = { name: "Karpuz", source: "label" as const, default_portion_g: 200, nutrients_per_100g: { energy: 30, sodium: 2 } };
  const addFood = async () => (await upsertFoods(me, claude, { foods: [FOOD] })).foods[0]!;
  /** 6b'de yazılmış, 100 gramında su değeri olan yiyecek. */
  async function foodWithOldWater() {
    const { id } = await addFood();
    await me.db.$client.query("insert into food_nutrients values ($1, 'water', 91)", [id]);
    return id;
  }

  test("su değeri hiçbir yoldan yazılmaz; hata log_water'ı söyler, geçerli besinler arasında su yoktur", async () => {
    await eat(TODAY, 100);
    const { id } = await addFood();
    const before = await contentsOf(me.db);
    const nutrients = { energy: 100, water: 200 };
    const said = async (run: () => unknown) => (await problemsOf(run)).map(({ message }) => message);
    const refused = (field: string, received: number | null = 200) => [`1. kayıt: ${field}.water verilmemeli: içilen su log_water ile kaydedilir, gelen: ${received}`];
    expect(await said(() => createEntries(me, claude, { entries: [freeEntry({ nutrients })] }))).toEqual(refused("nutrients"));
    expect(await said(() => updateEntries(me, claude, { entries: [{ id: 1, nutrients }] }))).toEqual(refused("nutrients"));
    expect(await said(() => updateEntries(me, claude, { entries: [{ id: 1, nutrients: { water: null } }] }))).toEqual(refused("nutrients", null));
    expect(await said(() => upsertFoods(me, claude, { foods: [{ ...FOOD, name: "Öteki", nutrients_per_100g: nutrients }] }))).toEqual(refused("nutrients_per_100g"));
    expect(await said(() => upsertFoods(me, claude, { foods: [{ id, nutrients_per_portion: nutrients }] }))).toEqual(refused("nutrients_per_portion"));
    const [unknown] = await problemsOf(() => createEntries(me, claude, { entries: [freeEntry({ nutrients: { su: 1 } })] }));
    expect(unknown?.expected).toMatch(/geçerli anahtarlar: energy/);
    expect(unknown?.expected).not.toContain("water");
    expect(await contentsOf(me.db)).toEqual(before);
  });

  test("eski değer düzeltmede satırda aynen kalır; listede, düzeltmenin yanıtında ve geçmişte görünmez", async () => {
    const food_id = await foodWithOldWater();
    const [entry] = (await createEntries(me, claude, { entries: [libraryEntry({ food_id, grams: 100 })] })).entries;
    await me.db.$client.query("insert into entry_nutrients values ($1, 'water', 91)", [entry!.id]);
    const { entry: edited } = await updateEntry(me, manual, { id: entry!.id, grams: 200, nutrients: { sodium: 7 } });
    expect([edited.nutrients, edited.precise_nutrients]).toEqual([{ energy: 60, sodium: 7 }, { energy: 60, sodium: 7 }]);
    expect((await listEntries(me)).entries[0]?.nutrients).toEqual({ energy: 60, sodium: 7 });
    expect((await entriesById(me, [entry!.id]))[0]?.nutrients).toEqual({ energy: 60, sodium: 7, water: 91 });
    const [update] = (await getHistory(me, {}, NOW)).changes;
    expect(update?.changed.map(({ field }) => field)).toEqual(["grams", "nutrients.energy", "nutrients.sodium"]);
  });

  test("yiyecekteki eski değer durur ama aramada görünmez ve yeni kayda geçmez", async () => {
    const id = await foodWithOldWater();
    await upsertFoods(me, claude, { foods: [{ id, nutrients_per_100g: { sodium: 3 } }] });
    expect((await foodsById(me, [id]))[0]?.nutrients_per_100g).toEqual({ energy: 30, sodium: 3, water: 91 });
    expect((await searchFoods(me)).foods[0]?.nutrients_per_100g).toEqual({ energy: 30, sodium: 3 });
    const { entries } = await createEntries(me, claude, { entries: [libraryEntry({ food_id: id, grams: 100 })] });
    expect((await entriesById(me, [entries[0]!.id]))[0]?.nutrients).toEqual({ energy: 30, sodium: 3 });
    const { changes } = await getHistory(me, {}, NOW);
    expect(JSON.stringify(changes)).not.toContain("nutrients.water");
  });

  test("kayıttan yapılan yiyeceğe eski su değeri taşınmaz ve bilinmeyen diye anılmaz", async () => {
    await eatWithOldWater(TODAY, 300);
    await eat(TODAY, 50);
    const { foods } = await upsertFoods(me, claude, { foods: [{ name: "Öğün", from_entries: [1, 2], default_portion_g: 100 }] });
    expect(foods[0]?.nutrients_per_100g).toEqual({ energy: 150 });
    expect(foods[0]).not.toHaveProperty("incomplete_nutrients");
  });
});
