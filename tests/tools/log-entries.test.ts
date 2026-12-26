import { describe, expect, test } from "vitest";
import { entries, nutrients } from "../../src/server/db/nutrition-schema.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS, THREE_ENTRIES } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const manual = { actor: "manual" as const };
const line = (data: any, key: string, day = 0) => data.day_summaries[day].nutrients.find((item: any) => item.key === key);

describe("log_entries", () => {
  test("biri kütüphaneden üç kayıt: kimlikler ve günün özeti, get_summary servisiyle aynı sayılarla", async () => {
    const { call, me } = await startTools();
    // 80 g kabuklu × 0,70 = 56 g; 100 gramı 574 kcal → 321,44 kcal, 30 g → 16,8 g, 18 mg → 10,08 mg.
    // Toplam tam hassasiyetle alınır, sonra besinin ondalığıyla gösterilir.
    await saveFood(me, manual, PUMPKIN_SEEDS);
    const [makarna, juice] = THREE_ENTRIES;
    const seeds = libraryEntry({ grams_basis: "with_shell" });
    const { isError, text, data } = await call("log_entries", { ...newId(), entries: [makarna, juice, seeds] });
    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual(data);
    expect(data.entries).toEqual([
      { id: 1, day: "2026-12-19", meal: "lunch", name: "Soslu makarna", energy: 620 },
      { id: 2, day: "2026-12-19", meal: "snack", name: "Elma suyu ve ayran", energy: 155 },
      { id: 3, day: "2026-12-19", meal: "snack", name: "Kabak çekirdeği", food_id: 1, grams: 80, edible_grams: 56, energy: 321 },
    ]);
    expect(data.warnings).toEqual([]);
    expect(data.day_summaries).toEqual([
      {
        date: "2026-12-19",
        entry_count: 3,
        low_confidence_energy_percent: 0,
        nutrients: [
          { key: "energy", unit: "kcal", total: 1096, entries_with_data: 3 },
          { key: "protein", unit: "g", total: 32, entries_with_data: 3 },
          { key: "carbs", unit: "g", total: null, entries_with_data: 0 },
          { key: "fat", unit: "g", total: 27, entries_with_data: 1 },
          { key: "fiber", unit: "g", total: null, entries_with_data: 0, target: { amount: 38, type: "min" } },
          {
            key: "sodium",
            unit: "mg",
            total: 2470,
            entries_with_data: 3,
            target: { amount: 2300, type: "max" },
            remaining: -170,
            target_percent: 107,
            status: "over",
          },
        ],
      },
    ]);
    const service = await getSummary(me, { date: "2026-12-19" });
    for (const { key, total, entries_with_data } of data.day_summaries[0].nutrients) {
      expect(service.nutrients.find((item) => item.key === key)).toMatchObject({ total, entries_with_data });
    }
    expect((await listChanges(me, { entity: "entry" })).changes.map((change) => change.actor)).toEqual(["claude", "claude", "claude"]);
  });

  test("üç örnek kayıt 1095 kcal, 32 g protein, 2460 mg sodyum verir", async () => {
    const { call } = await startTools();
    const { data } = await call("log_entries", { ...newId(), entries: THREE_ENTRIES });
    expect(["energy", "protein", "sodium"].map((key) => line(data, key).total)).toEqual([1095, 32, 2460]);
    expect(data.day_summaries[0].low_confidence_energy_percent).toBe(29);
  });

  test("sıfır sıfır, verisi olmayan null görünür", async () => {
    const { call } = await startTools();
    const entry = freeEntry({ nutrients: { energy: 0, fat: 0, carbs: null } });
    const { data } = await call("log_entries", { ...newId(), entries: [entry] });
    expect([line(data, "fat").total, line(data, "fat").entries_with_data]).toEqual([0, 1]);
    expect([line(data, "carbs").total, line(data, "carbs").entries_with_data]).toEqual([null, 0]);
    expect(data.entries[0].energy).toBe(0);
    const unknown = await call("log_entries", { ...newId(), entries: [freeEntry({ nutrients: { iron: 1 } })] });
    expect(unknown.data.entries[0].energy).toBeNull();
  });

  test("aynı client_request_id yeniden yazmaz ve aynı yanıtı döner; farklı içerik ve eksik kimlik araç hatasıdır", async () => {
    const { call, me } = await startTools();
    const count = async () => (await me.db.select().from(entries)).length;
    const request = { client_request_id: "ogle", entries: THREE_ENTRIES };
    const first = await call("log_entries", request);
    await call("log_entries", { ...newId(), entries: [freeEntry()] });
    expect(await call("log_entries", request)).toEqual(first);
    expect(await count()).toBe(4);

    const conflict = await call("log_entries", { ...request, entries: [freeEntry()] });
    expect(conflict).toMatchObject({ isError: true, data: { code: "conflict", problems: [{ field: "client_request_id" }] } });
    expect(conflict.text).toContain("yeni istek için yeni bir kimlik olmalı");
    expect(await call("log_entries", { entries: [freeEntry()] })).toMatchObject({
      isError: true,
      data: { code: "invalid_input", problems: [{ field: "client_request_id" }] },
    });
    expect(await count()).toBe(4);
  });

  test("ikincisi geçersiz üç kayıttan hiçbiri yazılmaz, hata düzeltmeyi söyler", async () => {
    const { call, me } = await startTools();
    const bad = (over: object) => call("log_entries", { ...newId(), entries: [freeEntry(), freeEntry(over), freeEntry()] });
    expect(await bad({ grams: -5 })).toMatchObject({
      isError: true,
      text: "2. kayıt: grams pozitif sayı olmalı, gelen: -5",
      data: { code: "invalid_input", problems: [{ position: 2, field: "grams", received: -5 }] },
    });
    expect((await bad({ nutrients: { kalori: 5 } })).text).toMatch(/^2\. kayıt: nutrients\.kalori .*geçerli anahtarlar: energy, protein/);
    expect((await bad({ food_id: 1, grams: 10 })).text).toContain("2. kayıt: name food_id ile birlikte verilmemeli");
    expect((await bad({ kalori: 5 })).text).toContain("2. kayıt: kalori bilinmeyen alan; geçerli alanlar: eaten_at, day, meal");
    expect(await me.db.select().from(entries)).toEqual([]);
  });

  test("sıra dışı değerler yazılır ve uyarı döner", async () => {
    const { call } = await startTools();
    const { isError, data } = await call("log_entries", {
      ...newId(),
      entries: [freeEntry({ nutrients: { energy: 3200 } }), freeEntry({ nutrients: { magnesium: 308000 } })],
    });
    expect(isError).toBe(false);
    expect(data.warnings).toMatchObject([
      { code: "high_energy", position: 1, received: 3200 },
      { code: "unusual_amount", position: 2, received: { magnesium: 308000 } },
    ]);
  });

  test("çok güne yayılan yazmada son üç günün özeti döner, kalanların tarihi söylenir", async () => {
    const { call } = await startTools();
    const list = Array.from({ length: 7 }, (_, index) => freeEntry({ eaten_at: `2026-12-1${index}` }));
    const { data } = await call("log_entries", { ...newId(), entries: list });
    expect(data.day_summaries.map((day: any) => day.date)).toEqual(["14", "15", "16"].map((day) => `2026-12-${day}`));
    expect(data.days_without_summary).toEqual(["10", "11", "12", "13"].map((day) => `2026-12-${day}`));
  });

  test("açıklama besin birimlerini veriden okur", async () => {
    const { client, app } = await startTools();
    await app.db.insert(nutrients).values({ key: "iodine", name: "İyot", unit: "mcg", group: "mineral" });
    const { tools } = await client.listTools();
    const description = tools.find((tool) => tool.name === "log_entries")?.description;
    expect(description).toContain("energy kcal, protein g");
    expect(description).toContain("iodine mcg");
  });

  test("açıklamalar olmadığı bilinen değerin 0 yazılacağını söyler", async () => {
    const { client } = await startTools();
    const { tools } = await client.listTools();
    const of = (name: string) => tools.find((tool) => tool.name === name)?.description ?? "";
    expect(of("log_entries")).toContain("Olmadığı bilinen değer ise 0 yazılır: sade kahvede protein ve yağ, mineral tabletinde kalori ve makrolar");
    expect(of("upsert_foods")).toContain("olmadığı bilinen 0 yazılır");
  });

  test("üçüncü günde yiyecek önerilir; önerilen kayıttan eklenince öneri biter, porsiyonla kaydedilir", async () => {
    const { call } = await startTools();
    const eat = async (eaten_at: string) => (await call("log_entries", { ...newId(), entries: [freeEntry({ name: "Soslu makarna", eaten_at })] })).data;
    expect(await eat("2026-12-17")).not.toHaveProperty("save_to_library");
    await eat("2026-12-18");
    const { save_to_library } = await eat("2026-12-19");
    expect(save_to_library).toEqual([{ entry_id: 3, name: "Soslu makarna", days: 3 }]);

    const saved = await call("upsert_foods", { ...newId(), foods: [{ from_entries: [save_to_library[0].entry_id], default_portion_g: 150 }] });
    expect(saved.data.foods).toMatchObject([{ id: 1, name: "Soslu makarna", macros_per_portion: { energy: 180 } }]);
    expect(await eat("2026-12-19")).not.toHaveProperty("save_to_library");
    const { data } = await call("log_entries", { ...newId(), entries: [libraryEntry({ food_id: 1, grams: undefined, portions: 2 })] });
    expect(data.entries).toMatchObject([{ grams: 300, energy: 360 }]);
  });

  test("hedefi konan makro yüzdesi ve durumuyla gelir", async () => {
    const { call, me } = await startTools();
    await setTargets(me, manual, { targets: [{ nutrient_key: "energy", amount: 2000, type: "min", valid_from: "2026-01-01" }] });
    const { data } = await call("log_entries", { ...newId(), entries: THREE_ENTRIES });
    expect(line(data, "energy")).toMatchObject({ target: { amount: 2000, type: "min" }, target_percent: 55, status: "neutral" });
  });
});
