import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { nutrients } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { listNutrients } from "../../src/server/services/nutrients.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { freeEntry } from "./helpers.ts";

describe("besin listesi", () => {
  test("24 besinle, belgedeki sırayla açılır", () => {
    const list = listNutrients(openDatabase(":memory:").db);
    expect(list).toHaveLength(24);
    expect(list[0]).toEqual({ key: "energy", name: "Kalori", unit: "kcal", group: "macro", decimals: 0 });
    expect(list[6]).toEqual({ key: "vitamin_a", name: "A vitamini", unit: "mcg RAE", group: "vitamin", decimals: 0 });
    expect(list.find((nutrient) => nutrient.key === "vitamin_b6")?.decimals).toBe(2);
    expect(list.at(-1)?.key).toBe("saturated_fat");
  });

  test("tabloya eklenen satır kod değişmeden listeye girer, pasif olan çıkar", () => {
    const { db, sqlite } = openDatabase(":memory:");
    sqlite.exec(`insert into nutrients (key, name, unit, "group") values ('iodine', 'İyot', 'mcg', 'mineral')`);
    db.update(nutrients).set({ active: false }).where(eq(nutrients.key, "caffeine")).run();
    const keys = listNutrients(db).map((nutrient) => nutrient.key);
    expect(keys.at(-1)).toBe("iodine");
    expect(keys).not.toContain("caffeine");
  });

  test("yeni besin kendi ondalık sayısıyla gösterilir", () => {
    const { db, sqlite } = openDatabase(":memory:");
    sqlite.exec(`insert into nutrients (key, name, unit, "group", decimals) values ('iodine', 'İyot', 'mcg', 'mineral', 3)`);
    const { entries } = createEntries(db, { actor: "claude" }, { entries: [freeEntry({ nutrients: { iodine: 12.34567 } })] });
    expect(entries[0]?.nutrients).toEqual({ iodine: 12.346 });
    const iodine = getSummary(db, { date: "2026-12-19" }).nutrients.find((nutrient) => nutrient.key === "iodine");
    expect(iodine?.total).toBe(12.346);
  });

  test("tohum yeniden çalışınca satır çoğalmaz ve değişmiş satır ezilmez", () => {
    const { db } = openDatabase(":memory:");
    db.update(nutrients).set({ name: "Enerji", active: false }).where(eq(nutrients.key, "energy")).run();
    const before = db.select().from(nutrients).all();
    seedDatabase(db);
    expect(db.select().from(nutrients).all()).toEqual(before);
  });
});
