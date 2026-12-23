import { describe, expect, test } from "vitest";
import { nutrients } from "../../src/server/db/nutrition-schema.ts";
import { openTestDatabase } from "../database.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { createFood } from "../../src/server/services/foods.ts";
import { periodRange } from "../../src/server/services/period.ts";
import { getSummary, type Summary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { freeEntry, libraryEntry, problemsOf, PUMPKIN_SEEDS, THREE_ENTRIES } from "./helpers.ts";

const claude = { actor: "claude" as const };
const of = (summary: Summary, key: string) => summary.nutrients.find((item) => item.key === key);
/** Her kaydı verilen gün ve besinlerle yazar. */
const logged = async (...list: [day: string, nutrients: Record<string, number | null>, over?: object][]) => {
  const db = await openTestDatabase();
  await createEntries(db, claude, {
    entries: list.map(([eaten_at, nutrients, over]) => freeEntry({ eaten_at, nutrients, ...over })),
  });
  return db;
};

describe("dönem sınırları", () => {
  test.each([
    ["day", "2026-12-19", "2026-12-19", "2026-12-19"],
    ["week", "2026-12-19", "2026-12-14", "2026-12-20"],
    ["week", "2026-12-14", "2026-12-14", "2026-12-20"],
    ["week", "2026-12-20", "2026-12-14", "2026-12-20"],
    ["week", "2027-01-01", "2026-12-28", "2027-01-03"],
    ["month", "2026-12-19", "2026-12-01", "2026-12-31"],
    ["month", "2028-02-10", "2028-02-01", "2028-02-29"],
  ] as const)("%s %s", (period, date, date_from, date_to) => {
    expect(periodRange(period, date)).toEqual({ date_from, date_to });
  });
});

describe("özet", () => {
  test("üç kaydın gün toplamı elle hesapla aynıdır", async () => {
    const db = await openTestDatabase();
    await createEntries(db, claude, { entries: THREE_ENTRIES });
    const summary = await getSummary(db, { date: "2026-12-19" });
    expect(summary).toMatchObject({ period: "day", logged_days: 1, entry_count: 3 });
    expect(of(summary, "energy")).toMatchObject({ total: 1095, daily_average: 1095, entries_with_data: 3 });
    expect(of(summary, "protein")).toMatchObject({ total: 32, entries_with_data: 3 });
    expect(of(summary, "sodium")).toMatchObject({ total: 2460, entries_with_data: 2 });
  });

  test("boş bırakılan besin sıfır sayılmaz: verisi olan kayıt sayısı eksik, hiç yoksa toplam boş döner", async () => {
    const db = await logged(
      ["2026-12-19", { energy: 100, iron: 4 }],
      ["2026-12-19", { energy: 100, iron: null }],
      ["2026-12-19", { energy: 100, zinc: 0 }],
    );
    const summary = await getSummary(db, { date: "2026-12-19" });
    expect(summary.entry_count).toBe(3);
    expect(of(summary, "iron")).toMatchObject({ total: 4, entries_with_data: 1 });
    expect(of(summary, "zinc")).toMatchObject({ total: 0, daily_average: 0, entries_with_data: 1 });
    expect(of(summary, "calcium")).toMatchObject({ total: null, daily_average: null, entries_with_data: 0 });
  });

  test("haftalık ortalama yediye değil kayıtlı gün sayısına bölünür", async () => {
    const db = await logged(
      ["2026-12-14", { energy: 1000 }],
      ["2026-12-14", { energy: 1000 }],
      ["2026-12-16", { energy: 1500 }],
      ["2026-12-20", { energy: 1000, protein: 30 }],
      ["2026-12-13", { energy: 9000 }],
      ["2026-12-21", { energy: 9000 }],
    );
    const week = await getSummary(db, { period: "week", date: "2026-12-17" });
    expect(week).toMatchObject({ date_from: "2026-12-14", date_to: "2026-12-20", logged_days: 3, entry_count: 4 });
    expect(of(week, "energy")).toMatchObject({ total: 4500, daily_average: 1500 });
    expect(of(week, "protein")).toMatchObject({ total: 30, daily_average: 10, entries_with_data: 1 });
    expect(await getSummary(db, { period: "month", date: "2026-12-01" })).toMatchObject({ logged_days: 5, entry_count: 6 });
  });

  test("istenen besinlerle sınırlanır, sayılar değişmez; bilinmeyen anahtar hata verir", async () => {
    const db = await logged(["2026-12-19", { energy: 500, iron: 4, protein: 10 }]);
    const all = await getSummary(db, { date: "2026-12-19" });
    const some = await getSummary(db, { date: "2026-12-19", nutrient_keys: ["iron", "energy"] });
    expect(some).toEqual({ ...all, nutrients: all.nutrients.filter((item) => ["energy", "iron"].includes(item.key)) });
    expect(some.nutrients).toHaveLength(2);
    expect(await problemsOf(() => getSummary(db, { nutrient_keys: ["energy", "kalori"] }))).toMatchObject([
      { position: null, field: "nutrient_keys.1", received: "kalori", expected: expect.stringContaining("geçerli anahtarlar") },
    ]);
  });

  test("kayıtsız dönem boş döner", async () => {
    const summary = await getSummary(await openTestDatabase(), { period: "week", date: "2026-12-17" });
    expect(summary).toMatchObject({ logged_days: 0, entry_count: 0 });
    expect(summary.nutrients).toHaveLength(24);
    expect(of(summary, "energy")).toMatchObject({ total: null, daily_average: null });
  });

  test("tarih verilmezse profilin bugünü kullanılır", async () => {
    const db = await openTestDatabase();
    // İstanbul'da 20 Aralık 03:00.
    expect((await getSummary(db, {}, new Date("2026-12-20T00:00:00Z"))).date_from).toBe("2026-12-19");
  });

  test("tabloya eklenen yeni besin kod değişmeden kayıt girişinde ve özette çalışır", async () => {
    const db = await openTestDatabase();
    await db.insert(nutrients).values({ key: "iodine", name: "İyot", unit: "mcg", group: "mineral" });
    await createEntries(db, claude, { entries: [freeEntry({ nutrients: { iodine: 75 } }), freeEntry()] });
    expect(of(await getSummary(db, { date: "2026-12-19" }), "iodine")).toMatchObject({
      name: "İyot",
      unit: "mcg",
      total: 75,
      entries_with_data: 1,
    });
  });
});

describe("hedefle karşılaştırma", () => {
  const day = async (nutrients: Record<string, number>) => getSummary(await logged(["2026-12-19", nutrients]), { date: "2026-12-19" });

  // Sodyum ve magnezyum tam sayıyla gösterilir; durum ve yüzde gösterilen değerden hesaplanır.
  // Yuvarlanan yüzde durumla çelişmez: hedef tutmadıysa %100 yazmaz, üst sınır aşıldıysa %100'de kalmaz.
  test.each([
    ["sodium", 2300.4, "neutral", 100],
    ["sodium", 2300.5, "over", 101],
    ["sodium", 2400, "over", 104],
    ["sodium", 100, "neutral", 4],
    ["magnesium", 400, "met", 100],
    ["magnesium", 399.6, "met", 100],
    ["magnesium", 399.4, "neutral", 99],
    ["magnesium", 520, "met", 130],
    ["magnesium", 200, "neutral", 50],
    ["magnesium", 199.5, "neutral", 50],
    ["magnesium", 199.4, "low", 49],
    ["magnesium", 0, "low", 0],
  ])("%s %d → %s", async (key, amount, status, target_percent) => {
    expect(of(await day({ [key]: amount }), key)).toMatchObject({ status, target_percent });
  });

  test("küçük değerli besin kendi ondalığıyla karşılaştırılır", async () => {
    // B6: 1,3 mg hedef, iki ondalık. 1,295 → 1,30 tutar; 1,294 → 1,29 tutmaz.
    expect(of(await day({ vitamin_b6: 1.295 }), "vitamin_b6")).toMatchObject({ total: 1.3, status: "met", target_percent: 100 });
    expect(of(await day({ vitamin_b6: 1.294 }), "vitamin_b6")).toMatchObject({ total: 1.29, status: "neutral", target_percent: 99 });
    expect(of(await day({ vitamin_b12: 2.35 }), "vitamin_b12")).toMatchObject({ total: 2.4, status: "met" });
  });

  test("toplamdaki ikili sayı artığı tutan hedefi tutmamış göstermez", async () => {
    // 100 gramda 300 mg, 56 g kabuklu × 0,70 = 117,6 mg; ama ikili sayıyla 117.59999999999998 çıkar.
    expect((300 * (56 * 0.7)) / 100 + 282.4).toBeLessThan(400);
    const db = await openTestDatabase();
    await createFood(db, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { magnesium: 300 } });
    await createEntries(db, claude, {
      entries: [libraryEntry({ grams: 56, grams_basis: "with_shell" }), freeEntry({ nutrients: { magnesium: 282.4 } })],
    });
    expect(of(await getSummary(db, { date: "2026-12-19" }), "magnesium")).toMatchObject({ total: 400, status: "met" });
  });

  test("hedefsiz ya da verisiz besinin yüzdesi ve durumu yoktur", async () => {
    const summary = await day({ water: 1500 });
    expect(of(summary, "water")).toMatchObject({ total: 1500, target: null, target_percent: null, status: null });
    expect(of(summary, "iron")).toMatchObject({ total: null, target: { amount: 8 }, target_percent: null, status: null });
  });

  test("dönemde toplam değil günlük ortalama hedefle karşılaştırılır", async () => {
    const db = await logged(["2026-12-14", { magnesium: 300 }], ["2026-12-15", { magnesium: 100 }]);
    expect(of(await getSummary(db, { period: "week", date: "2026-12-15" }), "magnesium")).toMatchObject({
      total: 400,
      target_percent: 50,
      status: "neutral",
    });
  });

  describe("around: yaklaşılacak değer", () => {
    const withAround = async (energy: number) => {
      const db = await logged(["2026-12-19", { energy }]);
      await setTargets(db, claude, { targets: [{ nutrient_key: "energy", amount: 2000, type: "around", valid_from: "2026-12-19" }] });
      return of(await getSummary(db, { date: "2026-12-19" }), "energy");
    };

    test.each([
      [980, 49, "low"],
      [1000, 50, "neutral"],
      [1780, 89, "neutral"],
      [1800, 90, "met"],
      [2000, 100, "met"],
      [2200, 110, "met"],
      [2209, 110, "met"],
      [2210, 111, "over"],
      [2220, 111, "over"],
      [10000, 500, "over"],
    ])("%d kcal / 2000 → %%%d, %s", async (energy, target_percent, status) => {
      expect(await withAround(energy)).toMatchObject({ target_percent, status, met_range: { from: 90, to: 110 } });
    });

    test("min ve max hedefin tamam aralığı yoktur; var olan hedefin türü değişmez", async () => {
      const summary = await getSummary(await logged(["2026-12-19", { magnesium: 400, sodium: 100 }]), { date: "2026-12-19" });
      expect(of(summary, "magnesium")).toMatchObject({ target: { type: "min" }, met_range: null });
      expect(of(summary, "sodium")).toMatchObject({ target: { type: "max" }, met_range: null });
    });
  });

  test("hedef değişince eski günün özeti eski hedefi kullanır", async () => {
    const db = await logged(["2026-12-18", { magnesium: 400 }], ["2026-12-19", { magnesium: 400 }]);
    const change = { nutrient_key: "magnesium", amount: 1000, type: "min" as const, valid_from: "2026-12-19" };
    await setTargets(db, claude, { targets: [change] });
    expect(of(await getSummary(db, { date: "2026-12-18" }), "magnesium")).toMatchObject({ target: { amount: 400 }, status: "met" });
    expect(of(await getSummary(db, { date: "2026-12-19" }), "magnesium")).toMatchObject({ target: { amount: 1000 }, status: "low" });
  });

  test("dönem içinde değişen hedefte son kayıtlı günün hedefi geçerlidir", async () => {
    const db = await logged(["2026-12-14", { iron: 8 }], ["2026-12-16", { iron: 8 }]);
    const change = (amount: number, valid_from: string) => ({ nutrient_key: "iron", amount, type: "min" as const, valid_from });
    await setTargets(db, claude, { targets: [change(10, "2026-12-16"), change(99, "2026-12-18")] });
    const week = await getSummary(db, { period: "week", date: "2026-12-14" });
    expect(week.target_date).toBe("2026-12-16");
    expect(of(week, "iron")?.target).toEqual({ amount: 10, type: "min", valid_from: "2026-12-16" });
    expect((await getSummary(db, { period: "week", date: "2026-11-30" })).target_date).toBe("2026-11-30");
  });
});

describe("tahmin payı", () => {
  test("kalorinin düşük güvenli kayıtlardan gelen kısmı", async () => {
    const low = { confidence: "low" };
    const db = await logged(
      ["2026-12-19", { energy: 300 }, low],
      ["2026-12-19", { protein: 10 }, low],
      ["2026-12-19", { energy: 500 }, { confidence: "medium" }],
      ["2026-12-19", { energy: 400 }, { confidence: "high" }],
    );
    const share = async (date: string) => (await getSummary(db, { date })).low_confidence_energy;
    expect(await share("2026-12-19")).toEqual({ amount: 300, percent: 25 });
    expect(await share("2026-12-18")).toEqual({ amount: null, percent: null });
  });

  test("hepsi güvenliyse sıfır, toplam kalori sıfırsa yüzde yoktur", async () => {
    const share = async (energy: number) =>
      (await getSummary(await logged(["2026-12-19", { energy }]), { date: "2026-12-19" })).low_confidence_energy;
    expect(await share(500)).toEqual({ amount: 0, percent: 0 });
    expect(await share(0)).toEqual({ amount: 0, percent: null });
  });
});

describe("bilinen sıfır", () => {
  // Bir yemek, makroları 0 yazılmış bir takviye ve hiç yazılmamış bir takviye.
  const meal = { energy: 500, protein: 20, carbs: 60, fat: 15, fiber: 5 };
  const zeroMacros = { energy: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, magnesium: 100 };

  test("makroları 0 yazılmış takviye günün makrolarını eksik veri yapmaz", async () => {
    const summary = await getSummary(await logged(["2026-12-19", meal], ["2026-12-19", zeroMacros]), { date: "2026-12-19" });
    for (const key of Object.keys(meal)) {
      expect(of(summary, key)).toMatchObject({ entries_with_data: summary.entry_count });
    }
    expect(of(summary, "energy")?.total).toBe(500);
  });

  test("makroları yazılmamış takviye yapar", async () => {
    const summary = await getSummary(await logged(["2026-12-19", meal], ["2026-12-19", { magnesium: 100 }]), { date: "2026-12-19" });
    for (const key of Object.keys(meal)) {
      expect(of(summary, key)).toMatchObject({ entries_with_data: 1 });
    }
    expect(summary.entry_count).toBe(2);
  });
});

describe("öğün toplamları", () => {
  test("kaydı olan öğünler sırasıyla, kalorinin toplamı ve verisi olan kayıt sayısıyla gelir", async () => {
    const db = await logged(
      ["2026-12-19", { energy: 300.4 }, { meal: "dinner" }],
      ["2026-12-19", { energy: 200.4 }, { meal: "breakfast" }],
      ["2026-12-19", { energy: 100.4 }, { meal: "breakfast" }],
      ["2026-12-19", { protein: 3 }, { meal: "breakfast" }],
      ["2026-12-19", { magnesium: 100 }, { meal: "supplement" }],
      ["2026-12-18", { energy: 999 }, { meal: "lunch" }],
    );
    expect((await getSummary(db, { date: "2026-12-19" })).meals).toEqual([
      // 200,4 + 100,4 = 300,8 → 301: tam hassasiyetle toplanır, sonra yuvarlanır.
      { meal: "breakfast", entry_count: 3, energy: 301, energy_entries_with_data: 2 },
      { meal: "dinner", entry_count: 1, energy: 300, energy_entries_with_data: 1 },
      { meal: "supplement", entry_count: 1, energy: null, energy_entries_with_data: 0 },
    ]);
  });

  test("silinen kayıt öğün toplamına girmez; kaydı olmayan gün öğünsüzdür", async () => {
    const db = await logged(["2026-12-19", { energy: 300 }, { meal: "dinner" }]);
    expect((await getSummary(db, { date: "2026-12-18" })).meals).toEqual([]);
    await deleteEntry(db, claude, { id: 1 });
    expect((await getSummary(db, { date: "2026-12-19" })).meals).toEqual([]);
  });
});
