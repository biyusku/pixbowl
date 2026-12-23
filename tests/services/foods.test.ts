import { beforeAll, describe, expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { createFood, readFoods, searchFoods, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { errorOf, libraryEntry, PUMPKIN_SEEDS, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };

describe("yiyecek ekleme", () => {
  test("bütün alanlarıyla saklanır, geçmişe yazılır", async () => {
    const db = await openTestDatabase();
    const { food, warnings } = await createFood(db, claude, PUMPKIN_SEEDS);
    expect(food).toEqual({ id: 1, ...PUMPKIN_SEEDS });
    expect(warnings).toEqual([]);
    expect(await readFoods(db, [1])).toEqual([food]);
    expect((await listChanges(db)).changes).toMatchObject([
      { entity: "food", entity_id: "1", action: "create", actor: "claude", before: null, after: food },
    ]);
  });

  test("verilmeyen alanlar bilinmiyor sayılır; null besin yazılmaz, sıfır yazılır", async () => {
    const db = await openTestDatabase();
    const { food } = await createFood(db, claude, {
      name: "Maden suyu",
      source: "label",
      nutrients_per_100g: { energy: 0, sodium: 12, iron: null },
    });
    expect(food).toEqual({
      id: 1,
      name: "Maden suyu",
      brand: null,
      aliases: [],
      edible_ratio: null,
      default_portion_g: null,
      source: "label",
      verified: false,
      nutrients_per_100g: { energy: 0, sodium: 12 },
    });
  });

  test.each([
    [{ edible_ratio: 70 }, "edible_ratio 0'dan büyük, en fazla 1 olan sayı olmalı, gelen: 70"],
    [{ edible_ratio: 0 }, "edible_ratio 0'dan büyük, en fazla 1 olan sayı olmalı, gelen: 0"],
    [
      { nutrients_per_100g: { iron: -1 } },
      "nutrients_per_100g.iron sıfır ya da pozitif sayı olmalı (bilinmiyorsa null), gelen: -1",
    ],
  ])("geçersiz değer reddedilir: %j", async (over, message) => {
    const db = await openTestDatabase();
    expect((await problemsOf(() => createFood(db, claude, { ...PUMPKIN_SEEDS, ...over })))[0]?.message).toBe(message);
    expect(await readFoods(db, [1])).toEqual([]);
  });

  test("besin veritabanından alınan değer kendi kaynağıyla saklanır, kayıtta da kullanılır", async () => {
    const db = await openTestDatabase();
    expect((await createFood(db, claude, { ...PUMPKIN_SEEDS, source: "database" })).food.source).toBe("database");
    const { entries } = await createEntries(db, claude, { entries: [libraryEntry({ source: "database" })] });
    expect(entries[0]?.source).toBe("database");
    expect(await problemsOf(() => createFood(db, claude, { ...PUMPKIN_SEEDS, source: "usda" as "database" }))).toMatchObject([
      { field: "source", expected: expect.stringContaining("label, database, photo_estimate") },
    ]);
  });

  test("bilinmeyen besinde geçerli anahtarlar söylenir", async () => {
    const db = await openTestDatabase();
    const food = { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 500, magnezyum: 1 } };
    expect(await problemsOf(() => createFood(db, claude, food))).toMatchObject([
      { field: "nutrients_per_100g.magnezyum", received: 1, expected: expect.stringContaining("magnesium") },
    ]);
  });

  test("aynı ad ve marka yazılır ama uyarı döner", async () => {
    const db = await openTestDatabase();
    await createFood(db, claude, PUMPKIN_SEEDS);
    const same = await createFood(db, claude, { ...PUMPKIN_SEEDS, name: "KABAK ÇEKİRDEĞİ" });
    expect(same.warnings).toMatchObject([{ code: "duplicate_food", message: expect.stringContaining("id 1") }]);
    expect((await createFood(db, claude, { ...PUMPKIN_SEEDS, brand: "Başka" })).warnings).toEqual([]);
  });
});

test("100 gramında 900 kcal'den fazlası olan yiyecek yazılır ama uyarı döner", async () => {
  const db = await openTestDatabase();
  const add = async (energy: number) =>
    (await createFood(db, claude, { name: `Yağ ${energy}`, source: "label", nutrients_per_100g: { energy } })).warnings;
  expect(await add(900)).toEqual([]);
  expect(await add(5000)).toMatchObject([
    {
      code: "unusual_amount",
      field: "nutrients_per_100g",
      received: { energy: 5000 },
      message: expect.stringContaining("energy 5000 kcal (100 g yiyecekte en çok 900 kcal olabilir)"),
    },
  ]);
});

test("100 gramda olağan dışı miktar yazılır ama uyarı döner, düzeltme dışındaki güncellemede yinelenmez", async () => {
  const db = await openTestDatabase();
  const { warnings } = await createFood(db, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { magnesium: 550_000, fat: 101 } });
  expect(warnings).toMatchObject([
    { code: "unusual_amount", field: "nutrients_per_100g", position: null, received: { fat: 101, magnesium: 550_000 } },
  ]);
  expect((await updateFood(db, claude, { id: 1, verified: true })).warnings).toEqual([]);
  expect((await updateFood(db, claude, { id: 1, nutrients_per_100g: { magnesium: 550 } })).warnings).toMatchObject([
    { received: { fat: 101 } },
  ]);
});

describe("yiyecek güncelleme", () => {
  test("yalnızca verilen alanlar ve besinler değişir", async () => {
    const db = await openTestDatabase();
    const { food: before } = await createFood(db, claude, PUMPKIN_SEEDS);
    const { food } = await updateFood(db, { actor: "manual" }, {
      id: before.id,
      verified: true,
      nutrients_per_100g: { energy: 559, iron: 8.8, sodium: null },
    });
    expect(food).toEqual({
      ...before,
      verified: true,
      nutrients_per_100g: { energy: 559, protein: 30, fat: 49, magnesium: 550, iron: 8.8 },
    });
    expect((await listChanges(db)).changes[0]).toMatchObject({ action: "update", actor: "manual", before, after: food });
  });

  test("olmayan yiyecek, boş güncelleme ve bilinmeyen besin hata verir", async () => {
    const db = await openTestDatabase();
    expect(await errorOf(() => updateFood(db, claude, { id: 99, verified: true }))).toMatchObject({
      code: "not_found",
      message: "id var olan bir yiyecek olmalı, gelen: 99",
    });
    await createFood(db, claude, PUMPKIN_SEEDS);
    expect((await problemsOf(() => updateFood(db, claude, { id: 1 })))[0]?.expected).toBe("id dışında en az bir alan içermeli");
    expect(await problemsOf(() => updateFood(db, claude, { id: 1, nutrients_per_100g: { x: 1 } }))).toHaveLength(1);
    expect((await readFoods(db, [1]))[0]).toEqual({ id: 1, ...PUMPKIN_SEEDS });
  });

  test("ad başka bir yiyecekle aynı olunca uyarı döner", async () => {
    const db = await openTestDatabase();
    await createFood(db, claude, PUMPKIN_SEEDS);
    await createFood(db, claude, { ...PUMPKIN_SEEDS, name: "Ayçekirdeği" });
    expect((await updateFood(db, claude, { id: 2, name: "kabak cekirdegi" })).warnings).toHaveLength(1);
    expect((await updateFood(db, claude, { id: 2, verified: true })).warnings).toEqual([]);
  });
});

describe("yiyecek arama", () => {
  const library = async () => {
    const db = await openTestDatabase();
    const add = (name: string, over: object = {}) =>
      createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 1 }, ...over });
    await add("Kabak çekirdeği");
    await add("Çilekli IŞIL İçecek", { brand: "Doğanay" });
    await add("Süzme yoğurt", { aliases: ["torba yoğurdu"] });
    await add("Yoğurt");
    return async (query?: string) => (await searchFoods(db, { query })).foods.map((food) => food.name);
  };
  let search: Awaited<ReturnType<typeof library>>;
  beforeAll(async () => {
    search = await library();
  });

  test.each([
    ["kabak çekirdeği", "Kabak çekirdeği"],
    ["kabak cekirdegi", "Kabak çekirdeği"],
    ["çekirdek", "Kabak çekirdeği"],
    ["CEKIRDEK", "Kabak çekirdeği"],
    ["ÇEKİRDEĞİ kabak", "Kabak çekirdeği"],
    ["kirde", "Kabak çekirdeği"],
    ["ışıl", "Çilekli IŞIL İçecek"],
    ["isil", "Çilekli IŞIL İçecek"],
    ["IŞIL", "Çilekli IŞIL İçecek"],
    ["içecek", "Çilekli IŞIL İçecek"],
    ["İÇECEK", "Çilekli IŞIL İçecek"],
    ["icecek doğanay", "Çilekli IŞIL İçecek"],
    ["torba", "Süzme yoğurt"],
  ])("%s", async (query, name) => {
    expect(await search(query)).toEqual([name]);
  });

  test.each([
    ["yoğurdu", ["Yoğurt (tam yağlı)"]],
    ["tam yağlı yoğurdu", ["Yoğurt (tam yağlı)"]],
    ["YOĞURDUNU", ["Yoğurt (tam yağlı)"]],
    ["ekmeği", ["Ekmek"]],
    ["ekmeğini", ["Ekmek"]],
    ["ekmeğe", ["Ekmek"]],
    ["mercimek çorbasını", ["Mercimek çorba"]],
    ["peyniri", ["Peynir"]],
    ["yoğurttan", ["Yoğurt (tam yağlı)"]],
    ["yoğurdundan", ["Yoğurt (tam yağlı)"]],
    ["ekmekten", ["Ekmek"]],
    ["ekmeğinden", ["Ekmek"]],
    ["peynirden", ["Peynir"]],
    ["mercimek çorbasından", ["Mercimek çorba"]],
    // Kökü kütüphanede olsa da ek olmayan bir fark eşleşmez.
    ["ekmekk", []],
    ["yoğurdum1", []],
    ["köy ekmeği", []],
    ["peynirli", []],
    ["köy ekmeğinden", []],
    ["ekmekden1", []],
  ])("yalnızca aranan sözcük ek almışsa da bulur: %s", async (query, names) => {
    const db = await openTestDatabase();
    for (const name of ["Yoğurt (tam yağlı)", "Ekmek", "Mercimek çorba", "Peynir"]) {
      await createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 1 } });
    }
    expect((await searchFoods(db, { query })).foods.map((food) => food.name)).toEqual(names);
  });

  test.each(["kabak çekirdeğini", "kabak çekirdeğine", "kabak çekirdeğinin", "kabak çekirdeğinden"])(
    "kütüphanedeki ad iyelik ekliyken üstüne gelen eki de tanır: %s",
    async (query) => {
      expect(await search(query)).toEqual(["Kabak çekirdeği"]);
    },
  );

  test("marka ve uzun ekli ad birlikte aranır", async () => {
    const db = await openTestDatabase();
    await createFood(db, claude, { name: "Yoğurt", brand: "Sütaş", source: "label", nutrients_per_100g: { energy: 60 } });
    expect((await searchFoods(db, { query: "sütaş yoğurdundan" })).total).toBe(1);
    expect((await searchFoods(db, { query: "pınar yoğurdundan" })).total).toBe(0);
  });

  test("ayrışık yazılmış Türkçe harfler de eşleşir", async () => {
    expect(await search("çekirdeği".normalize("NFD"))).toEqual(["Kabak çekirdeği"]);
  });

  test.each(["fındık", "kabak tatlısı", "çekirdekk", "", "  ", "!?"])("eşleşme yoksa boş liste: %j", async (query) => {
    expect(await search(query)).toEqual([]);
  });

  test("tam eşleşen ad önce gelir, metin verilmezse hepsi listelenir", async () => {
    expect(await search("yoğurt")).toEqual(["Yoğurt", "Süzme yoğurt"]);
    expect(await search()).toHaveLength(4);
  });

  test("sayfalanır", async () => {
    const db = await openTestDatabase();
    for (const name of ["Elma", "Armut", "Çilek"]) {
      await createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 50 } });
    }
    const page = await searchFoods(db, { limit: 2, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.foods.map((food) => food.name)).toEqual(["Çilek", "Elma"]);
  });
});

describe("son ve sık kullanılanlar başta", () => {
  /** Her yiyecekten verilen günlerde birer kayıt; bugün 2026-12-19. */
  const library = async (uses: Record<string, string[]>, extra: string[] = []) => {
    const db = await openTestDatabase();
    for (const name of [...Object.keys(uses), ...extra]) {
      await createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 100 } });
    }
    const ids = new Map((await searchFoods(db)).foods.map((food) => [food.name, food.id]));
    const list = Object.entries(uses).flatMap(([name, days]) =>
      days.map((eaten_at) => ({ eaten_at, meal: "lunch", food_id: ids.get(name), grams: 100, source: "label", confidence: "high" })),
    );
    if (list.length > 0) await createEntries(db, claude, { entries: list as never });
    return db;
  };
  const names = async (db: Parameters<typeof searchFoods>[0], query?: string) =>
    (await searchFoods(db, query === undefined ? {} : { query })).foods.map((food) => food.name);

  test("arama metni boşken en sık ve en son kullanılan başta, hiç kullanılmamışlar da listede", async () => {
    const db = await library(
      {
        // Üç hafta önce üç kez: 3 × 0,5^3 ≈ 0,4
        Armut: ["2026-11-28", "2026-11-28", "2026-11-28"],
        // Dün bir kez: 0,5^(1/7) ≈ 0,9
        Elma: ["2026-12-18"],
        // Geçen hafta her gün: ≈ 4,6
        Yulaf: ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19"],
      },
      ["Ayva", "Çilek"],
    );
    expect(await names(db)).toEqual(["Yulaf", "Elma", "Armut", "Ayva", "Çilek"]);
  });

  test("silinen kayıt sayılmaz", async () => {
    const db = await library({ Elma: ["2026-12-18"], Armut: ["2026-12-17"] });
    expect(await names(db)).toEqual(["Elma", "Armut"]);
    await deleteEntry(db, claude, { id: 1 });
    expect(await names(db)).toEqual(["Armut", "Elma"]);
  });

  test("arama metni varken de kullanım sırası geçerlidir; tam eşleşen ad yine önce gelir", async () => {
    const db = await library({ "Süzme yoğurt": ["2026-12-19"], "Meyveli yoğurt": ["2026-12-10"] }, ["Yoğurt", "Ayran yoğurdu"]);
    expect(await names(db, "yoğurt")).toEqual(["Yoğurt", "Süzme yoğurt", "Meyveli yoğurt", "Ayran yoğurdu"]);
  });
});
