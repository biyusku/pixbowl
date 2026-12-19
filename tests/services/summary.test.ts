import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { periodRange } from "../../src/server/services/period.ts";
import { getSummary, type Summary } from "../../src/server/services/summary.ts";
import { freeEntry, THREE_ENTRIES } from "./helpers.ts";

const claude = { actor: "claude" as const };
const of = (summary: Summary, key: string) => summary.nutrients.find((item) => item.key === key);
/** Her kaydı verilen gün ve besinlerle yazar. */
const logged = (...list: [day: string, nutrients: Record<string, number | null>, over?: object][]) => {
  const { db } = openDatabase(":memory:");
  createEntries(db, claude, {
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
  test("üç kaydın gün toplamı elle hesapla aynıdır", () => {
    const { db } = openDatabase(":memory:");
    createEntries(db, claude, { entries: THREE_ENTRIES });
    const summary = getSummary(db, { date: "2026-12-19" });
    expect(summary).toMatchObject({ period: "day", logged_days: 1, entry_count: 3 });
    expect(of(summary, "energy")).toMatchObject({ total: 1095, daily_average: 1095, entries_with_data: 3 });
    expect(of(summary, "protein")).toMatchObject({ total: 32, entries_with_data: 3 });
    expect(of(summary, "sodium")).toMatchObject({ total: 2460, entries_with_data: 2 });
  });

  test("boş bırakılan besin sıfır sayılmaz: verisi olan kayıt sayısı eksik, hiç yoksa toplam boş döner", () => {
    const db = logged(
      ["2026-12-19", { energy: 100, iron: 4 }],
      ["2026-12-19", { energy: 100, iron: null }],
      ["2026-12-19", { energy: 100, zinc: 0 }],
    );
    const summary = getSummary(db, { date: "2026-12-19" });
    expect(summary.entry_count).toBe(3);
    expect(of(summary, "iron")).toMatchObject({ total: 4, entries_with_data: 1 });
    expect(of(summary, "zinc")).toMatchObject({ total: 0, daily_average: 0, entries_with_data: 1 });
    expect(of(summary, "calcium")).toMatchObject({ total: null, daily_average: null, entries_with_data: 0 });
  });

  test("haftalık ortalama yediye değil kayıtlı gün sayısına bölünür", () => {
    const db = logged(
      ["2026-12-14", { energy: 1000 }],
      ["2026-12-14", { energy: 1000 }],
      ["2026-12-16", { energy: 1500 }],
      ["2026-12-20", { energy: 1000, protein: 30 }],
      ["2026-12-13", { energy: 9000 }],
      ["2026-12-21", { energy: 9000 }],
    );
    const week = getSummary(db, { period: "week", date: "2026-12-17" });
    expect(week).toMatchObject({ date_from: "2026-12-14", date_to: "2026-12-20", logged_days: 3, entry_count: 4 });
    expect(of(week, "energy")).toMatchObject({ total: 4500, daily_average: 1500 });
    expect(of(week, "protein")).toMatchObject({ total: 30, daily_average: 10, entries_with_data: 1 });
    expect(getSummary(db, { period: "month", date: "2026-12-01" })).toMatchObject({ logged_days: 5, entry_count: 6 });
  });

  test("kayıtsız dönem boş döner", () => {
    const summary = getSummary(openDatabase(":memory:").db, { period: "week", date: "2026-12-17" });
    expect(summary).toMatchObject({ logged_days: 0, entry_count: 0 });
    expect(summary.nutrients).toHaveLength(24);
    expect(of(summary, "energy")).toMatchObject({ total: null, daily_average: null });
  });

  test("tarih verilmezse profilin bugünü kullanılır", () => {
    const { db } = openDatabase(":memory:");
    // İstanbul'da 20 Aralık 03:00.
    expect(getSummary(db, {}, new Date("2026-12-20T00:00:00Z")).date_from).toBe("2026-12-19");
  });

  test("tabloya eklenen yeni besin kod değişmeden kayıt girişinde ve özette çalışır", () => {
    const { db, sqlite } = openDatabase(":memory:");
    sqlite.exec(`insert into nutrients (key, name, unit, "group") values ('iodine', 'İyot', 'mcg', 'mineral')`);
    createEntries(db, claude, { entries: [freeEntry({ nutrients: { iodine: 75 } }), freeEntry()] });
    expect(of(getSummary(db, { date: "2026-12-19" }), "iodine")).toMatchObject({
      name: "İyot",
      unit: "mcg",
      total: 75,
      entries_with_data: 1,
    });
  });
});
