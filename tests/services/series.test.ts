import { describe, expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { getSeries, type Series } from "../../src/server/services/series.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { freeEntry, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };
const WEEK = { date_from: "2026-12-14", date_to: "2026-12-20" };

/** Çarşamba hedefi değişen, bazı değerleri bilinmeyen, iki günü boş, bir kaydı silinmiş hafta. */
async function mixedWeek() {
  const db = await openTestDatabase();
  const day = (eaten_at: string, nutrients: Record<string, number | null>) => freeEntry({ eaten_at, nutrients });
  const energyFrom = (amount: number | null, valid_from: string) =>
    ({ nutrient_key: "energy", amount, type: "around" as const, valid_from });
  await createEntries(db, claude, {
    entries: [
      day("2026-12-14", { energy: 1200.4, iron: 3.33, magnesium: 100 }),
      day("2026-12-14", { energy: 900.3, iron: null, sodium: 2400 }),
      day("2026-12-15", { protein: 20 }),
      day("2026-12-16", { energy: 2100, magnesium: 0 }),
      day("2026-12-18", { energy: 2100, magnesium: 420, vitamin_b6: 1.294 }),
      day("2026-12-19", { energy: 9999 }),
    ],
  });
  await deleteEntry(db, claude, { id: 6 });
  await setTargets(db, claude, {
    targets: [energyFrom(2000, "2026-12-01"), energyFrom(3000, "2026-12-16"), energyFrom(null, "2026-12-18")],
  });
  return db;
}
const valueOf = (series: Series, date: string, key: string) =>
  series.days.find((day) => day.date === date)?.values.find((value) => value.key === key);

describe("gün gün seri", () => {
  test("her gün, o günün özetiyle alan alan aynıdır", async () => {
    const db = await mixedWeek();
    const series = await getSeries(db, WEEK);
    expect(series.days.map(({ date }) => date)).toEqual(
      ["14", "15", "16", "17", "18", "19", "20"].map((day) => `2026-12-${day}`),
    );
    for (const { date, entry_count, values } of series.days) {
      const summary = await getSummary(db, { period: "day", date });
      expect(entry_count).toBe(summary.entry_count);
      const days = values.map((value, index) => ({ ...series.nutrients[index], ...value, daily_average: value.total }));
      expect(days).toEqual(summary.nutrients);
    }
  });

  test("her gün kendi gününde geçerli hedefle karşılaştırılır", async () => {
    const series = await getSeries(await mixedWeek(), WEEK);
    // 1200,4 + 900,3 = 2100,7 → 2101; üç gün de yaklaşık aynı kalori, üç ayrı hedef.
    expect(valueOf(series, "2026-12-14", "energy")).toMatchObject({ total: 2101, target: { amount: 2000 }, target_percent: 105, status: "met" });
    expect(valueOf(series, "2026-12-16", "energy")).toMatchObject({ total: 2100, target: { amount: 3000 }, target_percent: 70, status: "neutral" });
    expect(valueOf(series, "2026-12-18", "energy")).toMatchObject({ total: 2100, target: null, target_percent: null, status: null });
  });

  test("kaydı olmayan gün, verisi olmayan besin ve eksik veri birbirinden ayrıdır", async () => {
    const series = await getSeries(await mixedWeek(), WEEK);
    const counts = Object.fromEntries(series.days.map(({ date, entry_count }) => [date.slice(-2), entry_count]));
    // 19'undaki tek kayıt silinmiştir.
    expect(counts).toEqual({ 14: 2, 15: 1, 16: 1, 17: 0, 18: 1, 19: 0, 20: 0 });
    const empty = { total: null, entries_with_data: 0, target_percent: null, status: null };
    expect(valueOf(series, "2026-12-17", "magnesium")).toMatchObject({ ...empty, target: { amount: 400 } });
    expect(valueOf(series, "2026-12-15", "magnesium")).toMatchObject({ ...empty, target: { amount: 400 } });
    expect(valueOf(series, "2026-12-14", "magnesium")).toMatchObject({ total: 100, entries_with_data: 1 });
    // Bilinen sıfır, verisi yok demek değildir.
    expect(valueOf(series, "2026-12-16", "magnesium")).toMatchObject({ total: 0, entries_with_data: 1, status: "low" });
  });

  test("istenen besinlerle sınırlanır, sayılar değişmez; bilinmeyen anahtar hata verir", async () => {
    const db = await mixedWeek();
    const all = await getSeries(db, WEEK);
    const some = await getSeries(db, { ...WEEK, nutrient_keys: ["magnesium", "energy"] });
    expect(some.nutrients.map(({ key }) => key)).toEqual(["energy", "magnesium"]);
    for (const [index, day] of some.days.entries()) {
      expect(day.values).toEqual(all.days[index]?.values.filter(({ key }) => ["energy", "magnesium"].includes(key)));
    }
    expect(await problemsOf(() => getSeries(db, { ...WEEK, nutrient_keys: ["kalori"] }))).toMatchObject([
      { field: "nutrient_keys.0", received: "kalori" },
    ]);
  });

  test("aralık en fazla 92 gündür; hata kaç gün istendiğini söyler", async () => {
    const db = await openTestDatabase();
    expect((await getSeries(db, { date_from: "2026-07-01", date_to: "2026-09-30" })).days).toHaveLength(92);
    expect(await problemsOf(() => getSeries(db, { date_from: "2026-07-01", date_to: "2026-10-01" }))).toMatchObject([
      { field: "date_to", message: 'date_to ile date_from arası en fazla 92 gün olmalı, istenen 93 gün, gelen: "2026-10-01"' },
    ]);
  });

  test("ters aralık ve eksik tarih anlaşılır hata verir; tek gün geçerlidir", async () => {
    const db = await openTestDatabase();
    expect(await problemsOf(() => getSeries(db, { date_from: "2026-12-20", date_to: "2026-12-14" }))).toMatchObject([
      { field: "date_to", received: "2026-12-14", expected: "date_from ile aynı ya da sonraki bir gün olmalı" },
    ]);
    expect(await problemsOf(() => getSeries(db, { date_from: "2026-12-20" } as never))).toMatchObject([{ field: "date_to" }]);
    expect((await getSeries(db, { date_from: "2026-12-20", date_to: "2026-12-20" })).days).toHaveLength(1);
  });
});
