import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { targets } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getTargetHistory, getTargets, setTargets } from "../../src/server/services/targets.ts";
import { problemsOf } from "./helpers.ts";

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

  test("yaklaşık hedefin tamam sayılan aralığı besinin biriminde ve ondalığıyla gelir; öteki türlerde yoktur", () => {
    const { db } = openDatabase(":memory:");
    const around = (nutrient_key: string, amount: number) =>
      ({ nutrient_key, amount, type: "around" as const, valid_from: "2026-12-19" });
    setTargets(db, { actor: "manual" }, { targets: [around("energy", 2375), around("vitamin_b6", 1.3)] });
    const { targets } = getTargets(db, { date: "2026-12-19" });
    const rangeOf = (key: string) => targets.find((item) => item.key === key)?.met_amounts;
    expect(rangeOf("energy")).toEqual({ from: 2138, to: 2613 });
    expect(rangeOf("vitamin_b6")).toEqual({ from: 1.17, to: 1.43 });
    expect([rangeOf("iron"), rangeOf("sodium"), rangeOf("water")]).toEqual([null, null, null]);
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

describe("hedef değiştirme", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  const manual = { actor: "manual" as const, now };
  const change = (over: object = {}) => ({
    nutrient_key: "energy",
    amount: 2400,
    type: "min" as const,
    valid_from: "2026-12-19",
    ...over,
  });

  test("başlangıç tarihinden itibaren geçerli olur, önceki günler değişmez", () => {
    const { db } = openDatabase(":memory:");
    setTargets(db, manual, { targets: [change({ amount: 2000, valid_from: "2026-12-01" })] });
    const result = setTargets(db, manual, { targets: [change()] });
    expect(result.changed).toEqual([change()]);
    expect(targetOf(result.current, "energy")).toEqual({ amount: 2400, type: "min", valid_from: "2026-12-19" });
    expect(targetOf(getTargets(db, { date: "2026-12-18" }), "energy")?.amount).toBe(2000);
    expect(targetOf(getTargets(db, { date: "2026-11-30" }), "energy")).toBeNull();
  });

  test("ileri tarihli hedef bugünkü listeyi değiştirmez", () => {
    const { db } = openDatabase(":memory:");
    const { current } = setTargets(db, manual, { targets: [change({ valid_from: "2027-01-01" })] });
    expect(current.date).toBe("2026-12-19");
    expect(targetOf(current, "energy")).toBeNull();
  });

  test("aynı tarih için ikinci çağrı düzeltir, null hedefi kaldırır", () => {
    const { db } = openDatabase(":memory:");
    setTargets(db, manual, { targets: [change()] });
    setTargets(db, manual, { targets: [change({ amount: 2500 })] });
    expect(targetOf(getTargets(db, { date: "2026-12-19" }), "energy")?.amount).toBe(2500);
    expect(targetOf(setTargets(db, manual, { targets: [change({ amount: null })] }).current, "energy")).toBeNull();
    expect(listChanges(db, { entity: "target", entity_id: "energy" }).changes).toMatchObject([
      { action: "update", actor: "manual", before: { amount: 2500 }, after: { amount: null } },
      { action: "update", before: { amount: 2400 }, after: { amount: 2500 } },
      { action: "create", before: null, after: { amount: 2400, valid_from: "2026-12-19" } },
    ]);
  });

  test.each(["2206-01-01", "1999-12-31"])("aralık dışı başlangıç tarihi reddedilir: %s", (valid_from) => {
    const { db } = openDatabase(":memory:");
    const change = { nutrient_key: "iron", amount: 10, type: "min" as const, valid_from };
    expect(problemsOf(() => setTargets(db, manual, { targets: [change] }))).toMatchObject([
      { position: 1, field: "valid_from", received: valid_from },
    ]);
  });

  test("listeden biri geçersizse hiçbiri yazılmaz", () => {
    const { db } = openDatabase(":memory:");
    const set = (...list: object[]) => problemsOf(() => setTargets(db, manual, { targets: list as never }));
    expect(set(change(), change({ nutrient_key: "kalori" }))[0]).toMatchObject({
      position: 2,
      field: "nutrient_key",
      received: "kalori",
      expected: expect.stringContaining("energy, protein, carbs"),
    });
    expect(set(change(), change({ amount: 0 }))[0]?.message).toBe("2. kayıt: amount pozitif sayı olmalı, gelen: 0");
    expect(set(change(), change())[0]).toMatchObject({ position: 2, field: "nutrient_key" });
    expect(targetOf(getTargets(db, { date: "2026-12-19" }), "energy")).toBeNull();
    expect(listChanges(db).changes).toEqual([]);
  });
});

describe("hedef geçmişi", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  const manual = { actor: "manual" as const, now };
  const iron = (amount: number | null, valid_from: string) => ({ nutrient_key: "iron", amount, type: "min" as const, valid_from });

  test("önceki değerler, kaldırma ve ileri tarihli satır en yeniden eskiye gelir", () => {
    const { db } = openDatabase(":memory:");
    setTargets(db, manual, {
      targets: [
        iron(10, "2026-12-01"),
        iron(null, "2026-12-10"),
        iron(12, "2026-12-19"),
        iron(14, "2026-12-20"),
        { ...iron(99, "2026-12-19"), nutrient_key: "zinc" },
      ],
    });
    const { today, history } = getTargetHistory(db, { nutrient_key: "iron" }, now);
    expect(today).toBe("2026-12-19");
    expect(history.map(({ amount, valid_from, state }) => [amount, valid_from, state])).toEqual([
      [14, "2026-12-20", "upcoming"],
      [12, "2026-12-19", "current"],
      [null, "2026-12-10", "past"],
      [10, "2026-12-01", "past"],
      [8, "2000-01-01", "past"],
    ]);
  });

  test("bugün kaldırılmış hedef geçerli satırdır; gece 03:00'te bugün hâlâ önceki gündür", () => {
    const { db } = openDatabase(":memory:");
    setTargets(db, manual, { targets: [iron(null, "2026-12-19")] });
    const states = (at: Date) => getTargetHistory(db, { nutrient_key: "iron" }, at).history.map(({ state }) => state);
    expect(states(now)).toEqual(["current", "past"]);
    expect(states(new Date("2026-12-19T00:00:00Z"))).toEqual(["upcoming", "current"]);
  });

  test("hiç hedefi olmamış besinin geçmişi boştur; bilinmeyen besin hata verir", () => {
    const { db } = openDatabase(":memory:");
    expect(getTargetHistory(db, { nutrient_key: "water" }, now).history).toEqual([]);
    expect(problemsOf(() => getTargetHistory(db, { nutrient_key: "su" }, now))).toMatchObject([
      { field: "nutrient_key", received: "su", expected: expect.stringContaining("geçerli anahtarlar") },
    ]);
  });
});
