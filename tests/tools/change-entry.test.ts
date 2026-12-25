import { describe, expect, test } from "vitest";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";

const manual = { actor: "manual" as const };
/** Elle girilmiş iki kayıt: 1 kütüphaneden (80 g), 2 serbest (180 kcal, 9 g protein). */
async function start() {
  const tools = await startTools();
  await createFood(tools.me, manual, PUMPKIN_SEEDS);
  await createEntries(tools.me, manual, { entries: [libraryEntry({ note: "akşam üstü" }), freeEntry()] });
  return tools;
}
const energy = (day: any) => day.nutrients.find((item: any) => item.key === "energy").total;

describe("update_entries", () => {
  test("gram değişince besinler yeniden hesaplanır; yanıt kısa satır, makrolar ve günün özetidir", async () => {
    const { call, me } = await start();
    await updateFood(me, manual, { id: 1, nutrients_per_100g: { energy: 1 } });
    const { isError, data } = await call("update_entries", { ...newId(), entries: [{ id: 1, grams: 50, grams_basis: "with_shell" }] });
    expect(isError).toBe(false);
    // 50 g kabuklu × 0,70 = 35 g; 100 gramı 574 kcal → 200,9 kcal, gösterilen 201. Yiyeceğin yeni değeri karışmaz.
    expect(data.entries).toEqual([
      {
        id: 1,
        day: "2026-12-19",
        meal: "snack",
        name: "Kabak çekirdeği",
        food_id: 1,
        grams: 50,
        edible_grams: 35,
        macros: { energy: 201, protein: 11, carbs: null, fat: 17, fiber: null },
      },
    ]);
    expect(data.day_summaries.map((day: any) => [day.date, energy(day)])).toEqual([["2026-12-19", 381]]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ action: "update", actor: "claude", entity_id: "1" });
  });

  test("yalnızca o düzeltmede verilen besinler, ince değeriyle ve son haliyle döner", async () => {
    const { call } = await start();
    const { data } = await call("update_entries", {
      ...newId(),
      entries: [{ id: 2, nutrients: { fiber: 2.3, energy: 412.5678, protein: null } }, { id: 1, grams: 40, nutrients: { iron: 1.23456 } }],
    });
    expect(data.entries).toMatchObject([
      { id: 2, macros: { energy: 413, protein: null, fiber: 2 } },
      { id: 1, macros: { energy: 230 } },
    ]);
    expect(data.entries.map((entry: any) => entry.nutrients)).toEqual([{ fiber: 2.3, energy: 412.57, protein: null }, { iron: 1.235 }]);
    const fiber = data.day_summaries[0].nutrients.find((item: any) => item.key === "fiber");
    expect(fiber.total).toBe(2);
  });

  test("iki kaydın saati tek çağrıda düzelir; etkilenen her günün özeti bir kez gelir", async () => {
    const { call } = await start();
    const { data } = await call("update_entries", {
      ...newId(),
      entries: [{ id: 1, eaten_at: "2026-12-18T20:00:00+03:00" }, { id: 2, eaten_at: "2026-12-19T03:30:00+03:00", day: "2026-12-19" }],
    });
    expect(data.entries.map(({ id, day }: any) => [id, day])).toEqual([[1, "2026-12-18"], [2, "2026-12-19"]]);
    expect(data.day_summaries.map((day: any) => [day.date, day.entry_count, energy(day)])).toEqual([
      ["2026-12-18", 1, 459],
      ["2026-12-19", 1, 180],
    ]);
  });

  test("serbest kayıtta gram tek başına değişirse uyarı döner; aynı kimlik ikinci kez yazmaz", async () => {
    const { call, me } = await start();
    const request = { ...newId(), entries: [{ id: 1, note: "x" }, { id: 2, grams: 300 }] };
    const first = await call("update_entries", request);
    expect(first.data.warnings).toMatchObject([{ code: "nutrients_unchanged", position: 2, message: expect.stringMatching(/^2\. kayıt: gram değişti/) }]);
    expect(await call("update_entries", request)).toEqual(first);
    expect((await listChanges(me, { entity: "entry", entity_id: "2" })).changes).toHaveLength(2);
    expect(await call("update_entries", { ...request, entries: [{ id: 1, note: "y" }] })).toMatchObject({ isError: true, data: { code: "conflict" } });
  });

  test("olmayan kayıt, boş düzeltme, boş liste ve yasak alan araç hatasıdır; sırası söylenir", async () => {
    const { call } = await start();
    const edit = (...entries: object[]) => call("update_entries", { ...newId(), entries });
    expect(await edit({ id: 1, note: "x" }, { id: 99, note: "x" })).toMatchObject({
      isError: true,
      text: "2. kayıt: id var olan bir kayıt olmalı, gelen: 99",
      data: { code: "not_found" },
    });
    expect((await edit({ id: 1, note: "x" }, { id: 2 })).text).toMatch(/^2\. kayıt: .*id dışında en az bir alan/);
    expect((await edit({ id: 1, food_id: 2 })).text).toContain("1. kayıt: food_id bilinmeyen alan");
    expect((await edit()).text).toContain("1 ile 100 arasında düzeltme");
    expect((await call("list_entries")).data.entries.map((entry: any) => entry.note)).toEqual(["akşam üstü", undefined]);
  });

  test("sığmayan besinler yazılmaz ama hangi kayıtlar olduğu söylenir", async () => {
    const { call, me } = await startTools();
    const keys = ["energy", "protein", "carbs", "fat", "fiber", "vitamin_c", "vitamin_a", "vitamin_d", "vitamin_e", "folate", "calcium", "iron", "magnesium", "zinc"];
    const nutrients = Object.fromEntries(keys.map((key) => [key, 1.23]));
    await createEntries(me, manual, { entries: Array.from({ length: 100 }, () => freeEntry()) });
    const { data } = await call("update_entries", { ...newId(), entries: Array.from({ length: 100 }, (_, index) => ({ id: index + 1, nutrients })) });
    const without = data.entries.filter((entry: any) => !entry.nutrients).map((entry: any) => entry.id);
    expect(without.length).toBeGreaterThan(0);
    expect(without.length).toBeLessThan(100);
    expect(data.details_omitted_for).toEqual(without);
    expect(data.entries[99].macros.energy).toBe(1);
  });
});

describe("delete_entry", () => {
  test("kayıt özetten ve varsayılan listeden düşer, geçmişte claude görünür", async () => {
    const { call, me } = await start();
    const { data } = await call("delete_entry", { ...newId(), id: 1 });
    expect(data.entry).toEqual({
      id: 1,
      day: "2026-12-19",
      meal: "snack",
      name: "Kabak çekirdeği",
      food_id: 1,
      grams: 80,
      energy: 459,
    });
    expect([data.day_summaries[0].entry_count, energy(data.day_summaries[0])]).toEqual([1, 180]);
    expect((await listEntries(me)).entries.map((entry) => entry.id)).toEqual([2]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ action: "delete", actor: "claude" });
  });

  test("olmayan ve zaten silinmiş kayıt araç hatasıdır", async () => {
    const { call } = await start();
    expect(await call("delete_entry", { ...newId(), id: 99 })).toMatchObject({ isError: true, data: { code: "not_found" } });
    await call("delete_entry", { ...newId(), id: 1 });
    expect(await call("delete_entry", { ...newId(), id: 1 })).toMatchObject({ isError: true, data: { code: "conflict" } });
  });
});

describe("restore_entry", () => {
  test("silinen kaydı özete geri koyar", async () => {
    const { call, me } = await start();
    await call("delete_entry", { ...newId(), id: 1 });
    const { data } = await call("restore_entry", { ...newId(), id: 1 });
    expect(data.entry.id).toBe(1);
    expect([data.day_summaries[0].entry_count, energy(data.day_summaries[0])]).toEqual([2, 639]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ action: "restore", actor: "claude" });
  });

  test("silinmemiş ve olmayan kayıt araç hatasıdır", async () => {
    const { call } = await start();
    expect(await call("restore_entry", { ...newId(), id: 1 })).toMatchObject({ isError: true, data: { code: "conflict" } });
    expect(await call("restore_entry", { ...newId(), id: 99 })).toMatchObject({ isError: true, data: { code: "not_found" } });
  });
});
