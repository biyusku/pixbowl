import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { nutrients } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { listNutrients } from "../../src/server/services/nutrients.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { freeEntry } from "./helpers.ts";

describe("besin listesi", () => {
  test("24 besinle, belgedeki sırayla açılır", async () => {
    const list = await listNutrients(await openTestDatabase());
    expect(list).toHaveLength(24);
    expect(list[0]).toEqual({ key: "energy", name: "Kalori", unit: "kcal", group: "macro", decimals: 0 });
    expect(list[6]).toEqual({ key: "vitamin_a", name: "A vitamini", unit: "mcg RAE", group: "vitamin", decimals: 0 });
    expect(list.find((nutrient) => nutrient.key === "vitamin_b6")?.decimals).toBe(2);
    expect(list.at(-1)?.key).toBe("saturated_fat");
  });

  test("tabloya eklenen satır kod değişmeden listeye girer, pasif olan çıkar", async () => {
    const db = await openTestDatabase();
    await db.insert(nutrients).values({ key: "iodine", name: "İyot", unit: "mcg", group: "mineral" });
    await db.update(nutrients).set({ active: false }).where(eq(nutrients.key, "caffeine"));
    const keys = (await listNutrients(db)).map((nutrient) => nutrient.key);
    expect(keys.at(-1)).toBe("iodine");
    expect(keys).not.toContain("caffeine");
  });

  test("yeni besin kendi ondalık sayısıyla gösterilir", async () => {
    const db = await openTestDatabase();
    await db.insert(nutrients).values({ key: "iodine", name: "İyot", unit: "mcg", group: "mineral", decimals: 3 });
    const { entries } = await createEntries(db, { actor: "claude" }, { entries: [freeEntry({ nutrients: { iodine: 12.34567 } })] });
    expect(entries[0]?.nutrients).toEqual({ iodine: 12.346 });
    const iodine = (await getSummary(db, { date: "2026-12-19" })).nutrients.find((nutrient) => nutrient.key === "iodine");
    expect(iodine?.total).toBe(12.346);
  });

  test("tohum yeniden çalışınca satır çoğalmaz ve değişmiş satır ezilmez", async () => {
    const db = await openTestDatabase();
    await db.update(nutrients).set({ name: "Enerji", active: false }).where(eq(nutrients.key, "energy"));
    const before = await db.select().from(nutrients);
    await seedDatabase(db);
    expect(await db.select().from(nutrients)).toEqual(before);
  });
});
