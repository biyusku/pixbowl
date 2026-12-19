import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { targets } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { getTargets } from "../../src/server/services/targets.ts";

const targetOf = (list: ReturnType<typeof getTargets>, key: string) =>
  list.targets.find((item) => item.key === key)?.target;

describe("hedefleri okuma", () => {
  test("belgedeki başlangıç hedefleriyle açılır", () => {
    const list = getTargets(openDatabase(":memory:").db, { date: "2026-12-19" });
    const amounts = Object.fromEntries(list.targets.map(({ key, target }) => [key, target && [target.amount, target.type]]));
    expect(amounts).toEqual({
      energy: null,
      protein: null,
      carbs: null,
      fat: null,
      fiber: [38, "min"],
      vitamin_c: [90, "min"],
      vitamin_a: [900, "min"],
      vitamin_d: [15, "min"],
      vitamin_e: [15, "min"],
      vitamin_b12: [2.4, "min"],
      folate: [400, "min"],
      calcium: [1000, "min"],
      iron: [8, "min"],
      magnesium: [400, "min"],
      zinc: [11, "min"],
      potassium: [3400, "min"],
      sodium: [2300, "max"],
      omega3_epa_dha: [250, "min"],
      choline: [550, "min"],
      vitamin_b6: [1.3, "min"],
      water: null,
      caffeine: [400, "max"],
      added_sugar: null,
      saturated_fat: null,
    });
  });

  test("o gün geçerli olan, başlangıcı o günden büyük olmayan en yeni hedeftir", () => {
    const { db } = openDatabase(":memory:");
    db.insert(targets)
      .values([
        { nutrient_key: "iron", amount: 12, type: "min", valid_from: "2026-12-20" },
        { nutrient_key: "iron", amount: 10, type: "min", valid_from: "2026-12-10" },
        { nutrient_key: "iron", amount: null, type: "min", valid_from: "2027-01-01" },
      ])
      .run();
    const ironOn = (date: string) => targetOf(getTargets(db, { date }), "iron");
    expect(ironOn("2026-12-09")?.amount).toBe(8);
    expect(ironOn("2026-12-10")).toEqual({ amount: 10, type: "min", valid_from: "2026-12-10" });
    expect(ironOn("2026-12-19")?.amount).toBe(10);
    expect(ironOn("2026-12-20")?.amount).toBe(12);
    expect(ironOn("2027-01-01")).toBeNull();
  });

  test("tarih verilmezse profilin bugünü kullanılır", () => {
    const { db } = openDatabase(":memory:");
    // İstanbul'da 20 Aralık 03:00, gün sınırından önce.
    expect(getTargets(db, {}, new Date("2026-12-20T00:00:00Z")).date).toBe("2026-12-19");
  });

  test("tohum yeniden çalışınca hedef çoğalmaz ve değiştirilmiş hedef ezilmez", () => {
    const { db } = openDatabase(":memory:");
    db.update(targets).set({ amount: 10 }).where(eq(targets.nutrient_key, "iron")).run();
    const before = db.select().from(targets).all();
    seedDatabase(db);
    expect(db.select().from(targets).all()).toEqual(before);
    expect(targetOf(getTargets(db), "iron")?.amount).toBe(10);
  });
});
