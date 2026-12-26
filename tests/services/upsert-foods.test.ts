/** `upsertFoods`: liste, porsiyon değeri ve kayıttan yiyecek (docs/parca-6b.md, bölüm 2). */
import { beforeEach, describe, expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { deleteFood, upsertFoods } from "../../src/server/services/food-writes.ts";
import { searchFoods } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { openTestUser } from "../database.ts";
import { type FoodInput, saveFood } from "../foods.ts";
import { queriesDuring } from "../neighbor.ts";
import { entriesById, errorOf, foodsById, freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./helpers.ts";

const claude = { actor: "claude" as const };

let me: UserDb;
beforeEach(async () => {
  me = await openTestUser();
});
const upsert = (...foods: FoodInput[]) => upsertFoods(me, claude, { foods });
const failure = async (...foods: FoodInput[]) => {
  const { code, problems } = await errorOf(() => upsert(...foods));
  return { code, problems: problems.map(({ position, field, expected }) => [position, field, expected]) };
};
const log = async (...entries: object[]) => (await createEntries(me, claude, { entries: entries as never })).entries;
/** Yiyeceğin bir porsiyonu kaydedilince günün dışında, boş bir günde ne yazıldığı. */
const onePortion = async (food_id: number) => {
  const [entry] = await log(libraryEntry({ food_id, grams: undefined, portions: 1, eaten_at: "2026-12-10" }));
  return entry!;
};
const total = async () => (await searchFoods(me)).total;

describe("porsiyon değeri", () => {
  const TABLET = { name: "Deneme tableti", source: "label" as const, default_portion_g: 1, nutrients_per_portion: { energy: 0, magnesium: 200, vitamin_d: 25 } };

  test("1 gramlık tablet uyarısız yazılır, bir porsiyonu etiketteki değeri verir", async () => {
    const { foods, warnings } = await upsert(TABLET);
    expect(warnings).toEqual([]);
    expect(foods).toMatchObject([{ id: 1, default_portion_g: 1, nutrients_per_100g: { energy: 0, magnesium: 20_000, vitamin_d: 2500 } }]);
    expect((await onePortion(1)).nutrients).toEqual({ energy: 0, magnesium: 200, vitamin_d: 25 });
  });

  test("mikrogramı miligram sanılmış değer porsiyonda da uyarı alır", async () => {
    const { warnings } = await upsert({ ...TABLET, nutrients_per_portion: { magnesium: 200_000 } });
    expect(warnings).toMatchObject([{ code: "unusual_amount", position: 1, field: "nutrients_per_portion", received: { magnesium: 200_000 }, message: expect.stringContaining("1 g yiyecekten ağır") }]);
    // Ağırlığı porsiyona sığsa da hedefin on katını aşan yakalanır.
    expect((await upsert({ ...TABLET, name: "Öteki", nutrients_per_portion: { vitamin_d: 25_000 } })).warnings).toMatchObject([{ received: { vitamin_d: 25_000 } }]);
  });

  test("çok küçük porsiyona hiç sığmayacak değer reddedilir, sığan en büyük değer yazılır ve kaydedilir", async () => {
    const tiny = (vitamin_d: number) => ({ ...TABLET, default_portion_g: 0.01, nutrients_per_portion: { vitamin_d } });
    expect(await failure(tiny(10_001))).toEqual({ code: "invalid_input", problems: [[1, "nutrients_per_portion.vitamin_d", "0.01 g'lık porsiyona sığacak bir değer olmalı"]] });
    await upsert(tiny(10_000));
    expect((await onePortion(1)).nutrients).toEqual({ vitamin_d: 10_000 });
  });

  test("düzeltmede porsiyon ya istekte ya yiyecekte olmalı; verilmeyen besin durur, null bilinmiyor yapar", async () => {
    await saveFood(me, claude, { ...PUMPKIN_SEEDS, default_portion_g: null });
    expect(await failure({ id: 1, nutrients_per_portion: { energy: 100 } })).toEqual({
      code: "invalid_input",
      problems: [[1, "default_portion_g", "nutrients_per_portion ile birlikte verilmeli: yiyeceğin porsiyonu tanımlı değil"]],
    });
    const { foods } = await upsert({ id: 1, default_portion_g: 50, nutrients_per_portion: { energy: 100, sodium: null } });
    expect(foods[0]).toMatchObject({ default_portion_g: 50 });
    expect(foods[0]?.nutrients_per_100g).toEqual({ energy: 200, protein: 30, fat: 49, magnesium: 550 });
    // Porsiyon artık yiyecekte; istekte verilen ondan önce gelir.
    expect((await upsert({ id: 1, nutrients_per_portion: { energy: 200 } })).foods[0]?.nutrients_per_100g.energy).toBe(400);
    expect((await upsert({ id: 1, default_portion_g: 25, nutrients_per_portion: { energy: 200 } })).foods[0]?.nutrients_per_100g.energy).toBe(800);
  });

  test("porsiyonu değişen yiyeceğin eski kaydı değişmez", async () => {
    await upsert(TABLET);
    const before = await onePortion(1);
    await upsert({ id: 1, default_portion_g: 2 });
    const [after] = await entriesById(me, [before.id]);
    expect(after).toMatchObject({ grams: 1, nutrients: { magnesium: 200 } });
  });
});

describe("kayıttan yiyecek", () => {
  test("tek serbest kayıt: ad, kaynak ve porsiyon kayıttan gelir; doğrulanmamıştır", async () => {
    await log(freeEntry({ name: "Paket makarna", grams: 85, source: "label", nutrients: { energy: 383, protein: 8.1, iron: null } }));
    const { foods, warnings } = await upsert({ from_entries: [1] });
    expect(warnings).toEqual([]);
    expect(foods).toMatchObject([{ id: 1, name: "Paket makarna", brand: null, aliases: [], edible_ratio: null, default_portion_g: 85, source: "label", verified: false }]);
    expect(foods[0]).not.toHaveProperty("incomplete_nutrients");
    expect(await onePortion(1)).toMatchObject({ grams: 85, precise_nutrients: { energy: 383, protein: 8.1 } });
    expect(Object.keys((await onePortion(1)).nutrients)).toEqual(["energy", "protein"]);
  });

  test("üç kayıtlık öğün: bir porsiyonu toplamdır; birinde bilinmeyen besin bilinmiyor kalır ve adı söylenir", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    await log(
      freeEntry({ name: "Tost ekmeği", grams: 60, source: "label", nutrients: { energy: 150, protein: 5, sodium: 300, iron: 1 } }),
      freeEntry({ name: "Kaşar", grams: 30.1, source: "photo_estimate", nutrients: { energy: 100.4, protein: 7.7, sodium: 0 } }),
      // Kabuğuyla tartıldı: yenen kısım 56 g. Demiri bilinmiyor.
      libraryEntry({ grams_basis: "with_shell" }),
    );
    const before = await entriesById(me, [1, 2, 3]);
    const { foods } = await upsert({ name: "Her zamanki tost", from_entries: [1, 2, 3] });
    expect(foods).toMatchObject([{ id: 2, default_portion_g: 146.1, source: "photo_estimate" }]);
    expect(foods[0]?.incomplete_nutrients?.toSorted()).toEqual(["fat", "iron", "magnesium"]);
    // 150 + 100,4 + 574 × 0,56; 5 + 7,7 + 16,8; 300 + 0 + 10,08
    expect((await onePortion(2)).precise_nutrients).toEqual({ energy: 571.84, protein: 29.5, sodium: 310.08 });
    // Eski kayıtlar yeni yiyeceğe bağlanmaz.
    expect(await entriesById(me, [1, 2, 3])).toEqual(before);
    expect((await listChanges(me)).changes.slice(0, 2)).toMatchObject([{ entity: "entry" }, { entity: "food", entity_id: "2", action: "create", before: null }]);
  });

  test("gramı bilinmeyen kayıt varsa porsiyon istenir; ne verilirse verilsin bir porsiyonun besinleri aynıdır", async () => {
    await log(freeEntry({ grams: 100 }), freeEntry({ nutrients: { energy: 20, protein: 1 } }));
    expect(await failure({ name: "Öğün", from_entries: [1, 2] })).toEqual({ code: "invalid_input", problems: [[1, "default_portion_g", expect.stringMatching(/^verilmeli: gramı bilinmeyen kayıt var \(2\)/)]] });
    expect(await failure({ name: "Öğün", from_entries: [1, 2], default_portion_g: null })).toMatchObject({ problems: [[1, "default_portion_g", expect.anything()]] });
    for (const [id, default_portion_g] of [[1, 350], [2, 7]] as const) {
      expect((await upsert({ name: `Öğün ${id}`, from_entries: [1, 2], default_portion_g })).foods).toMatchObject([{ id, default_portion_g }]);
      expect((await onePortion(id)).nutrients).toEqual({ energy: 200, protein: 10 });
    }
  });

  test.each<[string, Pick<FoodInput, "default_portion_g" | "portions">]>([
    ["tek porsiyonun gramıyla", { default_portion_g: 70 }],
    ["porsiyon sayısıyla", { portions: 2 }],
  ])("iki paketlik kayıt %s saklanınca bir porsiyon tek paketin, 140 gram iki paketin değerini verir", async (_how, portion) => {
    await log(freeEntry({ name: "Paket makarna", quantity_text: "2 paket", grams: 140, nutrients: { energy: 640, protein: 14 } }));
    expect((await upsert({ from_entries: [1], ...portion })).foods).toMatchObject([{ default_portion_g: 70 }]);
    expect(await onePortion(1)).toMatchObject({ grams: 70, nutrients: { energy: 320, protein: 7 } });
    const [both] = await log(libraryEntry({ food_id: 1, grams: 140 }));
    expect(both!.nutrients).toEqual({ energy: 640, protein: 14 });
  });

  test("gramı bilinmeyen iki paket: bir porsiyonun besinleri tahmin ne olursa olsun yarısıdır", async () => {
    await log(freeEntry({ quantity_text: "2 paket", nutrients: { energy: 640, protein: 14 } }));
    expect(await failure({ from_entries: [1], portions: 2 })).toMatchObject({ problems: [[1, "default_portion_g", expect.stringContaining("(1)")]] });
    for (const [id, default_portion_g] of [[1, 70], [2, 9]] as const) {
      expect((await upsert({ name: `Makarna ${id}`, from_entries: [1], portions: 2, default_portion_g })).foods).toMatchObject([{ id, default_portion_g }]);
      expect(await onePortion(id)).toMatchObject({ grams: default_portion_g, nutrients: { energy: 320, protein: 7 } });
    }
  });

  test("tartılmış öğünde verilen porsiyon toplamı değiştirmez; kabukluda yenen gram sayılır", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    // Kabuğuyla 80 g, yenen 56 g; 574 × 0,56 = 321,44 kcal.
    await log(freeEntry({ grams: 144, nutrients: { energy: 78.56 } }), libraryEntry({ grams_basis: "with_shell" }));
    expect((await upsert({ name: "Öğün", from_entries: [1, 2], default_portion_g: 50 })).foods).toMatchObject([{ id: 2, default_portion_g: 50 }]);
    // Toplam 200 g, 400 kcal: 50 gramı 100 kcal.
    expect((await onePortion(2)).nutrients.energy).toBe(100);
  });

  test("gramı bilinen kayıtta porsiyonun gramı ile sayısı birlikte verilmez", async () => {
    await log(freeEntry({ grams: 140 }));
    expect(await failure({ from_entries: [1], default_portion_g: 70, portions: 2 })).toEqual({
      code: "invalid_input",
      problems: [[1, "portions", expect.stringContaining("ikisinden biri yeter")]],
    });
    expect(await total()).toBe(0);
  });

  test("porsiyon kayıtların gram toplamıdır, ikili sayı artığı bırakmaz", async () => {
    await log(freeEntry({ grams: 0.1 }), freeEntry({ grams: 0.2 }));
    expect((await upsert({ name: "Baharat", from_entries: [1, 2] })).foods).toMatchObject([{ default_portion_g: 0.3 }]);
  });

  test("bölünmeyen porsiyon kısa yazılır, 100 gramın değeri bundan etkilenmez", async () => {
    await log(freeEntry({ grams: 100, nutrients: { energy: 500 } }), freeEntry({ grams: 1234.567 }));
    expect((await upsert({ from_entries: [1], portions: 3 })).foods).toMatchObject([{ default_portion_g: 33.333, nutrients_per_100g: { energy: 500 } }]);
    // Bölünmeyen toplam olduğu gibi kalır.
    expect((await upsert({ from_entries: [2] })).foods).toMatchObject([{ default_portion_g: 1234.567 }]);
  });

  test("rastgele değerlerle: yiyecek, kaynağı olan kayıtların gösterilen ve kesin toplamını verir", async () => {
    let seed = 20261226;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const KEYS = ["energy", "protein", "fat", "sodium", "vitamin_b12", "vitamin_d", "iron", "water"];
    for (let round = 0; round < 25; round++) {
      const eaten_at = `2026-11-${String(round + 1).padStart(2, "0")}`;
      const count = 1 + Math.floor(random() * 4);
      const entries = await log(
        ...Array.from({ length: count }, (_, index) =>
          freeEntry({ eaten_at, name: `Deneme ${round} ${index}`, grams: 0.1 + random() * 500, nutrients: Object.fromEntries(KEYS.map((key) => [key, random() * 10 ** Math.floor(random() * 4)])) }),
        ),
      );
      const day = async (date: string) => (await getSummary(me, { date })).nutrients.map(({ key, total }) => [key, total]);
      const expected = await day(eaten_at);
      // Sırayla: sayı verilmez, 0,5 ile 6 arası porsiyon, tek porsiyonun gramı.
      const grams = (await entriesById(me, entries.map(({ id }) => id))).reduce((sum, { edible_grams }) => sum + edible_grams!, 0);
      const portions = round % 3 === 0 ? 1 : (1 + Math.floor(random() * 12)) / 2;
      const portion = [{}, { portions }, { default_portion_g: grams / portions }][round % 3];
      const { foods } = await upsert({ name: `Öğün ${round}`, from_entries: entries.map(({ id }) => id), ...portion });
      expect(Math.abs(foods[0]!.default_portion_g! * portions - grams)).toBeLessThanOrEqual(grams * 5e-5);
      // Sayıyla bölünen porsiyon kısa yazılır; orada toplam gramıyla kaydedilir.
      const amount = round % 3 === 1 ? { grams } : { grams: undefined, portions };
      const [copy] = await log(libraryEntry({ food_id: foods[0]!.id, ...amount, eaten_at: `2026-10-${String(round + 1).padStart(2, "0")}` }));
      expect(await day(copy!.day), `tur ${round}`).toEqual(expected);
      const [stored, ...sources] = await entriesById(me, [copy!.id, ...entries.map(({ id }) => id)]);
      for (const key of KEYS) {
        const sum = sources.reduce((so, { nutrients }) => so + nutrients[key]!, 0);
        expect(Math.abs(stored!.nutrients[key]! - sum), `${round} ${key}`).toBeLessThanOrEqual(sum * 1e-11);
      }
    }
  });

  test("tek başına kütüphane kaydı hatadır, yiyeceğin kimliğini söyler; başka kayıtla birlikte olur", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    await saveFood(me, claude, { ...PUMPKIN_SEEDS, name: "Ayran" });
    await log(libraryEntry({ food_id: 2 }), freeEntry({ grams: 10 }));
    expect(await failure({ from_entries: [1] })).toEqual({ code: "invalid_input", problems: [[1, "from_entries", expect.stringContaining("zaten kütüphanedeki 2 kimlikli yiyecekten")]] });
    expect((await upsert({ name: "İkisi", from_entries: [1, 2] })).foods).toMatchObject([{ id: 3, default_portion_g: 90 }]);
  });

  test("olmayan ve silinmiş kayıt reddedilir, kimliği söylenir", async () => {
    await log(freeEntry({ grams: 10 }), freeEntry({ grams: 10 }));
    await deleteEntry(me, claude, { id: 2 });
    expect(await errorOf(() => upsert({ name: "Öğün", from_entries: [1, 2] }))).toMatchObject({ code: "conflict", problems: [{ position: 1, field: "from_entries", received: 2 }] });
    expect(await errorOf(() => upsert({ name: "Öğün", from_entries: [1, 98, 99] }))).toMatchObject({
      code: "not_found",
      problems: [{ position: 1, field: "from_entries", received: 98 }, { received: 99 }],
    });
    expect(await total()).toBe(0);
  });

  test("toplamı bir kayda sığmayan kayıtlardan yiyecek yapılmaz: bir porsiyonu hiç kaydedilemezdi", async () => {
    await log(...[1, 2].map(() => freeEntry({ grams: 10, nutrients: { sodium: 600_000 } })));
    expect(await failure({ name: "Öğün", from_entries: [1, 2] })).toMatchObject({ code: "invalid_input", problems: [[1, "from_entries", expect.anything()]] });
    // Porsiyonun gramı da, 100 grama çevrilen değer de sığmalı.
    await log(freeEntry({ grams: 600_000 }), freeEntry({ grams: 0.001, nutrients: { sodium: 5000 } }));
    for (const food of [{ from_entries: [3], portions: 0.5 }, { from_entries: [4] }]) {
      expect(await failure(food)).toMatchObject({ code: "invalid_input", problems: [[1, "from_entries", expect.anything()]] });
    }
    // Sığması gereken porsiyondur, toplam değil.
    expect((await upsert({ name: "Öğün", from_entries: [1, 2], portions: 2 })).foods).toHaveLength(1);
    expect(await failure({ name: "Öğün", from_entries: [1, 2], default_portion_g: 40 })).toMatchObject({ problems: [[1, "from_entries", expect.anything()]] });
  });
});

describe("hangi alanlar birlikte", () => {
  const label = { name: "Deneme", source: "label" as const };
  const per100 = { nutrients_per_100g: { energy: 1 } };
  const perPortion = { nutrients_per_portion: { energy: 1 } };
  test.each<[string, FoodInput, string[]]>([
    ["değersiz yeni yiyecek", label, ["nutrients_per_100g"]],
    ["iki yoldan değer", { ...label, ...per100, ...perPortion, default_portion_g: 5 }, ["nutrients_per_portion"]],
    ["üç yoldan değer", { ...label, ...per100, ...perPortion, default_portion_g: 5, from_entries: [1] }, ["nutrients_per_portion", "from_entries"]],
    ["100 gram ve kayıt", { ...label, ...per100, from_entries: [1] }, ["from_entries"]],
    ["porsiyonsuz porsiyon değeri", { ...label, ...perPortion }, ["default_portion_g"]],
    ["boş porsiyonla porsiyon değeri", { ...label, ...perPortion, default_portion_g: null }, ["default_portion_g"]],
    ["adsız", { source: "label", ...per100 }, ["name"]],
    ["kaynaksız", { name: "Deneme", ...per100 }, ["source"]],
    ["birkaç kayıt, adsız", { from_entries: [1, 2] }, ["name"]],
    ["aynı kayıt iki kez", { name: "Deneme", from_entries: [1, 1] }, ["from_entries"]],
    ["boş kayıt listesi", { name: "Deneme", from_entries: [] }, ["from_entries"]],
    ["31 kayıt", { name: "Deneme", from_entries: Array.from({ length: 31 }, (_, index) => index + 1) }, ["from_entries"]],
    ["kayıtsız porsiyon sayısı", { ...label, ...perPortion, default_portion_g: 5, portions: 2 }, ["portions"]],
    ["düzeltmede porsiyon sayısı", { id: 1, portions: 2 }, ["portions"]],
    ["sıfır porsiyon", { from_entries: [1], portions: 0 }, ["portions"]],
    ["düzeltmede kayıt", { id: 1, from_entries: [1] }, ["from_entries"]],
    ["düzeltmede iki yoldan değer", { id: 1, ...per100, ...perPortion }, ["nutrients_per_portion"]],
    ["düzeltmede boş porsiyonla porsiyon değeri", { id: 1, ...perPortion, default_portion_g: null }, ["default_portion_g"]],
    ["boş düzeltme", { id: 1 }, ["girdi"]],
    ["kimliksiz çıkarma", { removed: true }, ["id"]],
    ["çıkarırken düzeltme", { id: 1, removed: true, name: "Başka" }, ["removed"]],
    ["geri getirirken düzeltme", { id: 1, removed: false, ...per100 }, ["removed"]],
  ])("%s reddedilir", async (_what, food, fields) => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    await log(freeEntry({ grams: 10 }), freeEntry({ grams: 10 }));
    const { code, problems } = await failure(food);
    expect([code, ...problems.map(([position, field]) => `${position} ${field}`)]).toEqual(["invalid_input", ...fields.map((field) => `1 ${field}`)]);
    expect(await foodsById(me, [1, 2])).toEqual([{ id: 1, ...PUMPKIN_SEEDS, deleted_at: null }]);
  });

  test("boş ve 51'lik liste reddedilir", async () => {
    for (const count of [0, 51]) {
      expect(await failure(...Array.from({ length: count }, (_, index) => ({ ...PUMPKIN_SEEDS, name: `Deneme ${index}` })))).toMatchObject({
        problems: [[null, "foods", "1 ile 50 arasında yiyecek içeren liste olmalı"]],
      });
    }
  });
});

describe("liste", () => {
  test("ekleme, düzeltme, çıkarma ve geri getirme tek çağrıda; yanıt ve kimlikler listenin sırasıyladır", async () => {
    await upsert(...["Armut", "Elma", "Kiraz"].map((name) => ({ name, source: "label" as const, aliases: [`${name} eş`], nutrients_per_100g: { energy: 50, iron: 1 } })));
    await deleteFood(me, claude, { id: 3 });
    const { foods } = await upsert(
      { ...PUMPKIN_SEEDS, name: "Yeni 1" },
      { id: 2, name: "Yeşil elma", nutrients_per_100g: { iron: null, protein: 0 } },
      { id: 3, removed: false },
      { ...PUMPKIN_SEEDS, name: "Yeni 2" },
      { id: 1, removed: true },
    );
    expect(foods.map(({ id, name, deleted_at }) => [id, name, deleted_at !== null])).toEqual([
      [4, "Yeni 1", false],
      [2, "Yeşil elma", false],
      [3, "Kiraz", false],
      [5, "Yeni 2", false],
      [1, "Armut", true],
    ]);
    expect(await foodsById(me, [4, 2, 3, 5, 1])).toEqual(foods);
    expect(foods[1]).toMatchObject({ aliases: ["Elma eş"], source: "label", nutrients_per_100g: { energy: 50, protein: 0 } });
    expect(foods[1]?.nutrients_per_100g).not.toHaveProperty("iron");
    expect(foods[2]?.nutrients_per_100g).toEqual({ energy: 50, iron: 1 });
    expect((await listChanges(me)).changes.slice(0, 5).map(({ entity_id, action }) => [entity_id, action])).toEqual([
      ["1", "delete"], ["5", "create"], ["3", "restore"], ["2", "update"], ["4", "create"],
    ]);
  });

  test("biri bozuksa hiçbiri yazılmaz; hatalar sırasıyla ve birlikte döner", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    const before = [await foodsById(me, [1]), (await listChanges(me)).changes];
    const { code, problems } = await failure(
      { ...PUMPKIN_SEEDS, name: "Sağlam" },
      { id: 1, verified: true },
      { id: 99, verified: true },
      { id: 1, name: "İkinci kez" },
      { ...PUMPKIN_SEEDS, nutrients_per_100g: { magnezyum: 1 } },
      { name: "Öğün", from_entries: [77] },
      { id: 1, removed: false },
    );
    expect(code).toBe("invalid_input");
    expect(problems.map(([position, field]) => [position, field])).toEqual([[3, "id"], [4, "id"], [5, "nutrients_per_100g.magnezyum"], [6, "from_entries"], [7, "id"]]);
    expect([await foodsById(me, [1]), (await listChanges(me)).changes]).toEqual(before);
    expect(await total()).toBe(1);
  });

  test("hatalar aynı türdense kodu da odur; yalnızca listede bozuk olan söylenir", async () => {
    expect((await failure({ id: 98, verified: true }, { id: 99, verified: true })).code).toBe("not_found");
    await saveFood(me, claude, PUMPKIN_SEEDS);
    await deleteFood(me, claude, { id: 1 });
    expect(await failure({ id: 1, verified: true })).toMatchObject({ code: "conflict", problems: [[1, "id", expect.stringContaining("removed: false")]] });
    expect((await failure({ id: 1, removed: true })).code).toBe("conflict");
  });

  test("aynı istek kimliği bütün listeyi kapsar: ikinci istek yeniden yazmaz, aynı yanıtı alır", async () => {
    const context = { ...claude, client_request_id: "bir" };
    const input = { foods: [PUMPKIN_SEEDS, { ...PUMPKIN_SEEDS, name: "Ayran" }] };
    const first = await upsertFoods(me, context, input);
    expect(await upsertFoods(me, context, input)).toEqual(first);
    expect(await total()).toBe(2);
    expect(await errorOf(() => upsertFoods(me, context, { foods: [PUMPKIN_SEEDS] }))).toMatchObject({ code: "conflict" });
  });

  test("sorgu sayısı yiyecekle çarpılmaz", async () => {
    await log(...Array.from({ length: 50 }, (_, index) => freeEntry({ name: `Kayıt ${index}`, grams: 10 })));
    const add = (from: number, count: number) => Array.from({ length: count }, (_, index) => ({ name: `Yiyecek ${from + index}`, from_entries: [from + index] }));
    const edit = (ids: number[]) => ids.map((id) => ({ id, name: `Yeni ${id}`, nutrients_per_100g: { iron: id } }));
    const count = async (...foods: FoodInput[]) => (await queriesDuring(() => upsert(...foods))).length;
    const one = await count(...add(1, 1));
    expect(await count(...add(2, 25))).toBe(one);
    const oneEdit = await count(...edit([1]));
    expect(await count(...edit(Array.from({ length: 25 }, (_, index) => index + 2)))).toBe(oneEdit);
    expect(oneEdit).toBeLessThanOrEqual(20);
  });

  test("yarım kalmış emoji taşıyan ad düzeltmeyi düşürmez", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    expect((await upsert({ id: 1, name: "Ad \ud83c", aliases: ["eş \ud83c"] })).foods[0]).toMatchObject({ name: "Ad \ufffd", aliases: ["eş \ufffd"] });
  });
});

describe("aynı adlı yiyecek uyarısı", () => {
  test("sırasıyla söylenir; kütüphaneden çıkarılmış olan ayrıca anlatılır, geri getirilince de uyarılır", async () => {
    await saveFood(me, claude, PUMPKIN_SEEDS);
    await deleteFood(me, claude, { id: 1 });
    const { warnings } = await upsert({ ...PUMPKIN_SEEDS, name: "Başka" }, PUMPKIN_SEEDS);
    expect(warnings).toMatchObject([{ code: "duplicate_food", position: 2, message: "2. kayıt: Aynı ad ve markayla bir yiyecek kütüphaneden çıkarılmıştı: id 1" }]);
    expect((await upsert({ id: 1, removed: false })).warnings).toMatchObject([{ position: 1, message: expect.stringMatching(/başka bir yiyecek var: id 3$/) }]);
    expect((await upsert({ id: 1, removed: true })).warnings).toEqual([]);
  });

  test("düzeltme yalnızca yeni doğan uyarıyı söyler", async () => {
    const odd = { ...PUMPKIN_SEEDS, nutrients_per_100g: { magnesium: 200_000 } };
    expect((await upsert(PUMPKIN_SEEDS, odd)).warnings.map(({ code }) => code)).toEqual(["duplicate_food", "duplicate_food", "unusual_amount"]);
    expect((await upsert({ id: 2, aliases: ["çekirdek"] })).warnings).toEqual([]);
    expect((await upsert({ id: 2, removed: true })).warnings).toEqual([]);
  });
});
