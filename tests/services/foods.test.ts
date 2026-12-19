import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { createFood, readFoods } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { PUMPKIN_SEEDS, problemsOf } from "./helpers.ts";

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
