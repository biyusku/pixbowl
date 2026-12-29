import { describe, expect, test } from "vitest";
import { createEntries } from "../../src/server/services/entries.ts";
import { getSummary, type Summary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { freeEntry, THREE_ENTRIES } from "../services/helpers.ts";
import { startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
const lineOf = (data: any, key: string) => data.nutrients.find((item: any) => item.key === key);

/** Araç yanıtı servisin sonucundan yalnızca boş ve tekrarlanan alanlar atılarak elde edilir. */
function expectSameAs(data: any, summary: Summary) {
  // Öğün toplamları yalnızca sitenindir, araç yanıtında yoktur.
  const { nutrients, meals: _meals, water, ...rest } = summary;
  expect(data).toMatchObject(rest);
  expect(data).not.toHaveProperty("meals");
  expect(data).not.toHaveProperty("water");
  expect((data.drinks ?? []).map(({ id, amount_ml }: any) => [id, amount_ml])).toEqual((water?.drinks ?? []).map(({ id, amount_ml }) => [id, amount_ml]));
  expect([...data.nutrients.map((item: any) => item.key), ...data.no_data].sort()).toEqual(
    nutrients.map((item) => item.key).sort(),
  );
  for (const item of nutrients) {
    const line = lineOf(data, item.key);
    if (item.total === null) {
      expect(line).toBeUndefined();
      continue;
    }
    expect({
      total: line.total,
      daily_average: line.daily_average ?? line.total,
      unit: line.unit,
      entries_with_data: line.entries_with_data,
      target: line.target?.amount ?? null,
      type: line.target?.type ?? null,
      target_percent: line.target_percent ?? null,
      status: line.status ?? null,
    }).toEqual({
      total: item.total,
      daily_average: item.daily_average,
      unit: item.unit,
      entries_with_data: item.entries_with_data,
      target: item.target?.amount ?? null,
      type: item.target?.type ?? null,
      target_percent: item.target_percent,
      status: item.status,
    });
  }
}

describe("get_summary", () => {
  test("gün, hafta ve ay servisle aynı sonucu verir", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, {
      entries: [
        ...THREE_ENTRIES,
        freeEntry({ eaten_at: "2026-12-15", nutrients: { energy: 2000, protein: 60, fiber: 40 } }),
        freeEntry({ eaten_at: "2026-12-02", nutrients: { energy: 900, sodium: 0 } }),
      ],
    });
    for (const period of ["day", "week", "month"] as const) {
      const { isError, data } = await call("get_summary", { period, date: "2026-12-19" });
      expect(isError).toBe(false);
      expectSameAs(data, await getSummary(me, { period, date: "2026-12-19" }));
    }
    // Elle: hafta 2 kayıtlı gün, (1095 + 2000) / 2 = 1547,5; ay 3 gün, (1095 + 2000 + 900) / 3 = 1331,67.
    const week = await call("get_summary", { period: "week", date: "2026-12-16" });
    expect(week.data).toMatchObject({ date_from: "2026-12-14", date_to: "2026-12-20", logged_days: 2, entry_count: 4 });
    expect(lineOf(week.data, "energy")).toMatchObject({ total: 3095, daily_average: 1548 });
    const month = await call("get_summary", { period: "month", date: "2026-12-16" });
    expect(lineOf(month.data, "energy")).toMatchObject({ total: 3995, daily_average: 1332 });
  });

  test("remaining günde hedef eksi toplamdır; aşılan hedefte eksi, bilinmeyende ve hedefsizde yok, haftada ve ayda yok", async () => {
    const { call, me } = await startTools();
    const target = (nutrient_key: string, amount: number, type: "min" | "max" | "around" = "min") => ({ nutrient_key, amount, type, valid_from: "2026-01-01" });
    await setTargets(me, manual, { targets: [target("energy", 2000, "around"), target("protein", 90.7), target("vitamin_b12", 2.4), target("sodium", 2300, "max"), target("zinc", 11)] });
    const nutrients = { energy: 1999.6, protein: 31.4, vitamin_b12: 2.1, sodium: 2470, fat: 12 };
    const request = { client_request_id: "kalan", entries: [freeEntry({ nutrients })] };
    const written = await call("log_entries", request);
    const day = await call("get_summary");
    // Gösterilen toplamdan çıkarılır: 1999,6 kcal 2000 görünür, kalan 0'dır. 90,7 - 31 ikili sayı artığı bırakmaz.
    const expected = { energy: [2000, 0], protein: [31, 59.7], vitamin_b12: [2.1, 0.3], sodium: [2470, -170] };
    for (const [key, [total, remaining]] of Object.entries(expected)) {
      const line = lineOf(day.data, key);
      expect([line.total, line.remaining], key).toEqual([total, remaining]);
      expect(line.total + line.remaining, key).toBeCloseTo(line.target.amount, 9);
    }
    expect(lineOf(day.data, "fat")).not.toHaveProperty("remaining");
    expect(day.data.no_data).toContain("zinc");

    const short = written.data.day_summaries[0];
    expect(["energy", "protein", "sodium"].map((key) => lineOf(short, key).remaining)).toEqual([0, 59.7, -170]);
    expect(lineOf(short, "fat")).not.toHaveProperty("remaining");
    // Lifin hedefi vardır, verisi yoktur: kalan "hepsi" değil, bilinmiyor.
    expect(lineOf(short, "fiber")).toMatchObject({ total: null, target: { amount: 38 } });
    expect(lineOf(short, "fiber")).not.toHaveProperty("remaining");
    expect(await call("log_entries", request)).toEqual(written);

    for (const period of ["week", "month"]) {
      expect(JSON.stringify((await call("get_summary", { period })).data), period).not.toContain("remaining");
    }
  });

  test("verilmeyen dönem ve tarih bugünün özetidir; sıfır ile bilinmeyen karışmaz", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, { entries: [freeEntry({ nutrients: { energy: 0, iron: null } })] });
    const { data } = await call("get_summary");
    expect([data.period, data.date_from]).toEqual(["day", "2026-12-19"]);
    expect(lineOf(data, "energy")).toEqual({ key: "energy", unit: "kcal", total: 0, entries_with_data: 1 });
    expect(data.no_data).toContain("iron");
    expect(data.no_data).not.toContain("energy");
  });

  test("hedefi olan besinin toplamı sıfırsa yüzdesi de yazılır, atılmaz", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, { entries: [freeEntry({ nutrients: { energy: 100, iron: 0 } })] });
    expect(lineOf((await call("get_summary")).data, "iron")).toEqual({
      key: "iron",
      unit: "mg",
      total: 0,
      entries_with_data: 1,
      target: { amount: 8, type: "min" },
      remaining: 8,
      target_percent: 0,
      status: "low",
    });
  });

  test("kayıtsız gün: bütün besinler no_data'da", async () => {
    const { call } = await startTools();
    const { data } = await call("get_summary", { date: "2026-12-01" });
    expect(data).toMatchObject({ logged_days: 0, entry_count: 0, nutrients: [] });
    expect(data.no_data).toHaveLength(24);
  });

  test("dönem içinde değişen hedefin başlangıcı yazılır", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, { entries: [freeEntry({ nutrients: { energy: 2000, iron: 4 } })] });
    await setTargets(me, manual, {
      targets: [{ nutrient_key: "energy", amount: 2500, type: "min", valid_from: "2026-12-17" }],
    });
    const { data } = await call("get_summary", { period: "week" });
    expect(lineOf(data, "energy").target).toEqual({ amount: 2500, type: "min", valid_from: "2026-12-17" });
    expect(lineOf(data, "iron").target).toEqual({ amount: 8, type: "min" });
    expect(lineOf((await call("get_summary")).data, "energy").target).toEqual({ amount: 2500, type: "min" });
  });

  test("yalnızca istenen besinler döner, bilinmeyen anahtar araç hatasıdır", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, { entries: THREE_ENTRIES });
    const { data } = await call("get_summary", { nutrient_keys: ["protein", "carbs"] });
    expect([data.nutrients.map((item: any) => item.key), data.no_data]).toEqual([["protein"], ["carbs"]]);
    const wrong = await call("get_summary", { nutrient_keys: ["kalori"] });
    expect(wrong).toMatchObject({ isError: true, data: { code: "invalid_input" } });
    expect(wrong.text).toContain("geçerli anahtarlar: energy");
  });
});
