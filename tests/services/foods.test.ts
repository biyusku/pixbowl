import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { createFood, readFoods, searchFoods, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { errorOf, libraryEntry, PUMPKIN_SEEDS, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };

describe("yiyecek ekleme", () => {
  test("bütün alanlarıyla saklanır, geçmişe yazılır", () => {
    const { db } = openDatabase(":memory:");
    const { food, warnings } = createFood(db, claude, PUMPKIN_SEEDS);
    expect(food).toEqual({ id: 1, ...PUMPKIN_SEEDS });
    expect(warnings).toEqual([]);
    expect(readFoods(db, [1])).toEqual([food]);
    expect(listChanges(db).changes).toMatchObject([
      { entity: "food", entity_id: "1", action: "create", actor: "claude", before: null, after: food },
    ]);
  });

  test("verilmeyen alanlar bilinmiyor sayılır; null besin yazılmaz, sıfır yazılır", () => {
    const { db } = openDatabase(":memory:");
    const { food } = createFood(db, claude, {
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
  ])("geçersiz değer reddedilir: %j", (over, message) => {
    const { db } = openDatabase(":memory:");
    expect(problemsOf(() => createFood(db, claude, { ...PUMPKIN_SEEDS, ...over }))[0]?.message).toBe(message);
    expect(readFoods(db, [1])).toEqual([]);
  });

  test("besin veritabanından alınan değer kendi kaynağıyla saklanır, kayıtta da kullanılır", () => {
    const { db } = openDatabase(":memory:");
    expect(createFood(db, claude, { ...PUMPKIN_SEEDS, source: "database" }).food.source).toBe("database");
    const { entries } = createEntries(db, claude, { entries: [libraryEntry({ source: "database" })] });
    expect(entries[0]?.source).toBe("database");
    expect(problemsOf(() => createFood(db, claude, { ...PUMPKIN_SEEDS, source: "usda" as "database" }))).toMatchObject([
      { field: "source", expected: expect.stringContaining("label, database, photo_estimate") },
    ]);
  });

  test("bilinmeyen besinde geçerli anahtarlar söylenir", () => {
    const { db } = openDatabase(":memory:");
    const food = { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 500, magnezyum: 1 } };
    expect(problemsOf(() => createFood(db, claude, food))).toMatchObject([
      { field: "nutrients_per_100g.magnezyum", received: 1, expected: expect.stringContaining("magnesium") },
    ]);
  });

  test("aynı ad ve marka yazılır ama uyarı döner", () => {
    const { db } = openDatabase(":memory:");
    createFood(db, claude, PUMPKIN_SEEDS);
    const same = createFood(db, claude, { ...PUMPKIN_SEEDS, name: "KABAK ÇEKİRDEĞİ" });
    expect(same.warnings).toMatchObject([{ code: "duplicate_food", message: expect.stringContaining("id 1") }]);
    expect(createFood(db, claude, { ...PUMPKIN_SEEDS, brand: "Başka" }).warnings).toEqual([]);
  });
});

test("100 gramında 900 kcal'den fazlası olan yiyecek yazılır ama uyarı döner", () => {
  const { db } = openDatabase(":memory:");
  const add = (energy: number) =>
    createFood(db, claude, { name: `Yağ ${energy}`, source: "label", nutrients_per_100g: { energy } }).warnings;
  expect(add(900)).toEqual([]);
  expect(add(5000)).toMatchObject([
    {
      code: "unusual_amount",
      field: "nutrients_per_100g",
      received: { energy: 5000 },
      message: expect.stringContaining("energy 5000 kcal (100 g yiyecekte en çok 900 kcal olabilir)"),
    },
  ]);
});

test("100 gramda olağan dışı miktar yazılır ama uyarı döner, düzeltme dışındaki güncellemede yinelenmez", () => {
  const { db } = openDatabase(":memory:");
  const { warnings } = createFood(db, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { magnesium: 550_000, fat: 101 } });
  expect(warnings).toMatchObject([
    { code: "unusual_amount", field: "nutrients_per_100g", position: null, received: { fat: 101, magnesium: 550_000 } },
  ]);
  expect(updateFood(db, claude, { id: 1, verified: true }).warnings).toEqual([]);
  expect(updateFood(db, claude, { id: 1, nutrients_per_100g: { magnesium: 550 } }).warnings).toMatchObject([
    { received: { fat: 101 } },
  ]);
});

describe("yiyecek güncelleme", () => {
  test("yalnızca verilen alanlar ve besinler değişir", () => {
    const { db } = openDatabase(":memory:");
    const { food: before } = createFood(db, claude, PUMPKIN_SEEDS);
    const { food } = updateFood(db, { actor: "manual" }, {
      id: before.id,
      verified: true,
      nutrients_per_100g: { energy: 559, iron: 8.8, sodium: null },
    });
    expect(food).toEqual({
      ...before,
      verified: true,
      nutrients_per_100g: { energy: 559, protein: 30, fat: 49, magnesium: 550, iron: 8.8 },
    });
    expect(listChanges(db).changes[0]).toMatchObject({ action: "update", actor: "manual", before, after: food });
  });

  test("olmayan yiyecek, boş güncelleme ve bilinmeyen besin hata verir", () => {
    const { db } = openDatabase(":memory:");
    expect(errorOf(() => updateFood(db, claude, { id: 99, verified: true }))).toMatchObject({
      code: "not_found",
      message: "id var olan bir yiyecek olmalı, gelen: 99",
    });
    createFood(db, claude, PUMPKIN_SEEDS);
    expect(problemsOf(() => updateFood(db, claude, { id: 1 }))[0]?.expected).toBe("id dışında en az bir alan içermeli");
    expect(problemsOf(() => updateFood(db, claude, { id: 1, nutrients_per_100g: { x: 1 } }))).toHaveLength(1);
    expect(readFoods(db, [1])[0]).toEqual({ id: 1, ...PUMPKIN_SEEDS });
  });

  test("ad başka bir yiyecekle aynı olunca uyarı döner", () => {
    const { db } = openDatabase(":memory:");
    createFood(db, claude, PUMPKIN_SEEDS);
    createFood(db, claude, { ...PUMPKIN_SEEDS, name: "Ayçekirdeği" });
    expect(updateFood(db, claude, { id: 2, name: "kabak cekirdegi" }).warnings).toHaveLength(1);
    expect(updateFood(db, claude, { id: 2, verified: true }).warnings).toEqual([]);
  });
});

describe("yiyecek arama", () => {
  const library = () => {
    const { db } = openDatabase(":memory:");
    const add = (name: string, over: object = {}) =>
      createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 1 }, ...over });
    add("Kabak çekirdeği");
    add("Çilekli IŞIL İçecek", { brand: "Doğanay" });
    add("Süzme yoğurt", { aliases: ["torba yoğurdu"] });
    add("Yoğurt");
    return (query?: string) => searchFoods(db, { query }).foods.map((food) => food.name);
  };
  const search = library();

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
  ])("%s", (query, name) => {
    expect(search(query)).toEqual([name]);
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
  ])("yalnızca aranan sözcük ek almışsa da bulur: %s", (query, names) => {
    const { db } = openDatabase(":memory:");
    for (const name of ["Yoğurt (tam yağlı)", "Ekmek", "Mercimek çorba", "Peynir"]) {
      createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 1 } });
    }
    expect(searchFoods(db, { query }).foods.map((food) => food.name)).toEqual(names);
  });

  test.each(["kabak çekirdeğini", "kabak çekirdeğine", "kabak çekirdeğinin", "kabak çekirdeğinden"])(
    "kütüphanedeki ad iyelik ekliyken üstüne gelen eki de tanır: %s",
    (query) => {
      expect(search(query)).toEqual(["Kabak çekirdeği"]);
    },
  );

  test("marka ve uzun ekli ad birlikte aranır", () => {
    const { db } = openDatabase(":memory:");
    createFood(db, claude, { name: "Yoğurt", brand: "Sütaş", source: "label", nutrients_per_100g: { energy: 60 } });
    expect(searchFoods(db, { query: "sütaş yoğurdundan" }).total).toBe(1);
    expect(searchFoods(db, { query: "pınar yoğurdundan" }).total).toBe(0);
  });

  test("ayrışık yazılmış Türkçe harfler de eşleşir", () => {
    expect(search("çekirdeği".normalize("NFD"))).toEqual(["Kabak çekirdeği"]);
  });

  test.each(["fındık", "kabak tatlısı", "çekirdekk", "", "  ", "!?"])("eşleşme yoksa boş liste: %j", (query) => {
    expect(search(query)).toEqual([]);
  });

  test("tam eşleşen ad önce gelir, metin verilmezse hepsi listelenir", () => {
    expect(search("yoğurt")).toEqual(["Yoğurt", "Süzme yoğurt"]);
    expect(search()).toHaveLength(4);
  });

  test("sayfalanır", () => {
    const { db } = openDatabase(":memory:");
    for (const name of ["Elma", "Armut", "Çilek"]) {
      createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 50 } });
    }
    const page = searchFoods(db, { limit: 2, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.foods.map((food) => food.name)).toEqual(["Çilek", "Elma"]);
  });
});

describe("son ve sık kullanılanlar başta", () => {
  /** Her yiyecekten verilen günlerde birer kayıt; bugün 2026-12-19. */
  const library = (uses: Record<string, string[]>, extra: string[] = []) => {
    const { db } = openDatabase(":memory:");
    for (const name of [...Object.keys(uses), ...extra]) {
      createFood(db, claude, { name, source: "label", nutrients_per_100g: { energy: 100 } });
    }
    const ids = new Map(searchFoods(db).foods.map((food) => [food.name, food.id]));
    const list = Object.entries(uses).flatMap(([name, days]) =>
      days.map((eaten_at) => ({ eaten_at, meal: "lunch", food_id: ids.get(name), grams: 100, source: "label", confidence: "high" })),
    );
    if (list.length > 0) createEntries(db, claude, { entries: list as never });
    return db;
  };
  const names = (db: Parameters<typeof searchFoods>[0], query?: string) =>
    searchFoods(db, query === undefined ? {} : { query }).foods.map((food) => food.name);

  test("arama metni boşken en sık ve en son kullanılan başta, hiç kullanılmamışlar da listede", () => {
    const db = library(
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
    expect(names(db)).toEqual(["Yulaf", "Elma", "Armut", "Ayva", "Çilek"]);
  });

  test("silinen kayıt sayılmaz", () => {
    const db = library({ Elma: ["2026-12-18"], Armut: ["2026-12-17"] });
    expect(names(db)).toEqual(["Elma", "Armut"]);
    deleteEntry(db, claude, { id: 1 });
    expect(names(db)).toEqual(["Armut", "Elma"]);
  });

  test("arama metni varken de kullanım sırası geçerlidir; tam eşleşen ad yine önce gelir", () => {
    const db = library({ "Süzme yoğurt": ["2026-12-19"], "Meyveli yoğurt": ["2026-12-10"] }, ["Yoğurt", "Ayran yoğurdu"]);
    expect(names(db, "yoğurt")).toEqual(["Yoğurt", "Süzme yoğurt", "Meyveli yoğurt", "Ayran yoğurdu"]);
  });
});
