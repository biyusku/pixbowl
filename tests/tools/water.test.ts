import { describe, expect, test } from "vitest";
import { createEntries } from "../../src/server/services/entries.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { logWater } from "../../src/server/services/water.ts";
import { contentsOf } from "../database.ts";
import { freeEntry } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
const lineOf = (data: any, key: string) => data.nutrients.find((item: any) => item.key === key);

describe("log_water", () => {
  test("etkilenen her günün toplamını, hedefini, kalanını ve kayıtlarını kısaca verir", async () => {
    const { call, me } = await startTools();
    await setTargets(me, manual, { targets: [{ nutrient_key: "water", amount: 2000, type: "min", valid_from: "2026-12-19" }] });
    const { isError, text, data } = await call("log_water", {
      ...newId(),
      drinks: [{ amount_ml: 250, drunk_at: "2026-12-19T13:30:00+03:00" }, { amount_ml: 2000, day: "2026-12-19" }, { amount_ml: 500, drunk_at: "2026-12-18" }],
    });
    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual(data);
    expect(data).toEqual({
      days: [
        { date: "2026-12-18", total_ml: 500, drinks: [{ id: 3, amount_ml: 500 }] },
        {
          date: "2026-12-19",
          total_ml: 2250,
          target: { amount: 2000, type: "min" },
          remaining_ml: -250,
          drinks: [{ id: 1, time: "13:30", amount_ml: 250 }, { id: 2, amount_ml: 2000 }],
        },
      ],
    });
  });

  test("saat kullanıcının saat dilimindedir; zaman verilmeyen su şimdi içilmiştir", async () => {
    const { call } = await startTools();
    // Testlerin saati 12:00Z, İstanbul'da 15:00.
    const { data } = await call("log_water", { ...newId(), drinks: [{ amount_ml: 200 }, { amount_ml: 300, drunk_at: "2026-12-19T06:05:00Z" }] });
    expect(data.days[0].drinks).toEqual([{ id: 2, time: "09:05", amount_ml: 300 }, { id: 1, time: "15:00", amount_ml: 200 }]);
  });

  test("yanlış kayıt aynı çağrıda silinip doğrusu eklenir; gün boşalınca toplam null olur", async () => {
    const { call } = await startTools();
    await call("log_water", { ...newId(), drinks: [{ amount_ml: 2500, day: "2026-12-19" }] });
    const fixed = await call("log_water", { ...newId(), drinks: [{ amount_ml: 250, day: "2026-12-19" }], remove: [1] });
    expect(fixed.data.days).toEqual([{ date: "2026-12-19", total_ml: 250, drinks: [{ id: 2, amount_ml: 250 }] }]);
    const empty = await call("log_water", { ...newId(), remove: [2] });
    expect(empty.data.days).toEqual([{ date: "2026-12-19", total_ml: null, drinks: [] }]);
  });

  test("biri geçersizse hiçbiri yazılmaz; bütün sorunlar yerleriyle söylenir", async () => {
    const { app, call } = await startTools();
    const before = await contentsOf(app.db);
    const { isError, data } = await call("log_water", { ...newId(), drinks: [{ amount_ml: 250 }, { amount_ml: 250, drunk_at: "2206-01-01" }], remove: [7] });
    expect(isError).toBe(true);
    expect(data.problems.map(({ position, field }: any) => [position, field])).toEqual([[2, "drunk_at"], [1, "remove"]]);
    expect((await call("log_water", newId())).text).toBe("drinks ya da remove verilmeli, gelen: yok");
    expect(await contentsOf(app.db)).toEqual(before);
  });

  test("yalnızca sıra dışı günde uyarı vardır", async () => {
    const { call } = await startTools();
    const { data } = await call("log_water", { ...newId(), drinks: [{ amount_ml: 250, day: "2026-12-25" }] });
    expect(data.warnings).toEqual(["1. kayıt: kayıt ileri bir güne yazıldı: 2026-12-25, bugün: 2026-12-19"]);
  });

  test("çok kayıtlı günde son yazılanlar kalır, kaçının yazılmadığı söylenir; toplam tamdır", async () => {
    const { call, me } = await startTools();
    for (let index = 0; index < 6; index++) {
      await logWater(me, manual, { drinks: Array.from({ length: 20 }, () => ({ amount_ml: 10, drunk_at: "2026-12-19T12:00:00+03:00" })) });
    }
    // En erken saatli ama en son yazılan: sırada başta, yine de yanıtta.
    const { data } = await call("log_water", { ...newId(), drinks: [{ amount_ml: 30, drunk_at: "2026-12-19T08:00:00+03:00" }] });
    expect(data.days[0]).toMatchObject({ total_ml: 1230, omitted_drinks: 21 });
    expect(data.days[0].drinks).toHaveLength(100);
    expect(data.days[0].drinks[0]).toEqual({ id: 121, time: "08:00", amount_ml: 30 });
    expect((await call("get_summary")).data).toMatchObject({ omitted_drinks: 21, drinks: data.days[0].drinks });
  });
});

describe("get_summary'de su", () => {
  test("günde kayıtlarıyla gelir, haftada yalnızca toplam ve su yazılan günlerin ortalaması; hiç eksik görünmez", async () => {
    const { call, me } = await startTools();
    await createEntries(me, manual, { entries: [freeEntry(), freeEntry()] });
    await logWater(me, manual, { drinks: [{ amount_ml: 750, day: "2026-12-19" }, { amount_ml: 250, day: "2026-12-17" }] });
    const day = (await call("get_summary")).data;
    expect(day.drinks).toEqual([{ id: 1, amount_ml: 750 }]);
    expect(lineOf(day, "water")).toEqual({ key: "water", unit: "ml", total: 750, entries_with_data: 2 });
    const week = (await call("get_summary", { period: "week" })).data;
    expect(week).not.toHaveProperty("drinks");
    expect(week.logged_days).toBe(1);
    expect(lineOf(week, "water")).toMatchObject({ total: 1000, daily_average: 500, entries_with_data: 2 });
  });

  test("su yazılmamış günde ve su istenmediğinde kayıt listesi yoktur", async () => {
    const { call, me } = await startTools();
    expect((await call("get_summary")).data).not.toHaveProperty("drinks");
    await logWater(me, manual, { drinks: [{ amount_ml: 750 }] });
    expect((await call("get_summary", { nutrient_keys: ["energy"] })).data).not.toHaveProperty("drinks");
  });
});

test("kayda yazılmak istenen su, Claude'a nereye yazacağını söyleyen hatayı döndürür", async () => {
  const { call } = await startTools();
  const { isError, text } = await call("log_entries", { ...newId(), entries: [freeEntry({ nutrients: { energy: 0, water: 250 } })] });
  expect([isError, text]).toEqual([true, "1. kayıt: nutrients.water verilmemeli: içilen su log_water ile kaydedilir, gelen: 250"]);
});
