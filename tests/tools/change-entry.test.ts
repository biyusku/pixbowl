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

describe("update_entry", () => {
  test("gram değişince besinler yeniden hesaplanır, günün özeti döner", async () => {
    const { call, me } = await start();
    await updateFood(me, manual, { id: 1, nutrients_per_100g: { energy: 1 } });
    const { isError, data } = await call("update_entry", { ...newId(), id: 1, grams: 50, grams_basis: "with_shell" });
    expect(isError).toBe(false);
    // 50 g kabuklu × 0,70 = 35 g; 100 gramı 574 kcal → 200,9 kcal; günün toplamında 201. Yiyeceğin yeni değeri karışmaz.
    expect(data.entry).toEqual({
      id: 1,
      day: "2026-12-19",
      meal: "snack",
      name: "Kabak çekirdeği",
      food_id: 1,
      grams: 50,
      grams_basis: "with_shell",
      edible_grams: 35,
      source: "weighed",
      confidence: "high",
      note: "akşam üstü",
      nutrients: { energy: 200.9, protein: 10.5, fat: 17.15, magnesium: 192.5, sodium: 6.3 },
    });
    expect(data.day_summaries.map((day: any) => [day.date, energy(day)])).toEqual([["2026-12-19", 381]]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ action: "update", actor: "claude", entity_id: "1" });
  });

  test("başka güne taşınan kayıt iki günün özetini döndürür", async () => {
    const { call } = await start();
    const { data } = await call("update_entry", { ...newId(), id: 2, eaten_at: "2026-12-18T20:00:00+03:00" });
    expect(data.entry.eaten_at).toBe("2026-12-18T20:00:00+03:00");
    expect(data.day_summaries.map((day: any) => [day.date, energy(day)])).toEqual([
      ["2026-12-18", 180],
      ["2026-12-19", 459],
    ]);
  });

  test("serbest kayıtta gram tek başına değişirse uyarı döner; aynı kimlik ikinci kez yazmaz", async () => {
    const { call, me } = await start();
    const request = { ...newId(), id: 2, grams: 300 };
    const first = await call("update_entry", request);
    expect(first.data.warnings).toMatchObject([{ code: "nutrients_unchanged" }]);
    expect(await call("update_entry", request)).toEqual(first);
    expect((await listChanges(me, { entity: "entry", entity_id: "2" })).changes).toHaveLength(2);
  });

  test("olmayan kayıt, boş düzeltme ve yasak alan araç hatasıdır", async () => {
    const { call } = await start();
    expect(await call("update_entry", { ...newId(), id: 99, note: "x" })).toMatchObject({
      isError: true,
      text: "id var olan bir kayıt olmalı, gelen: 99",
      data: { code: "not_found" },
    });
    expect((await call("update_entry", { ...newId(), id: 1 })).text).toContain("id dışında en az bir alan");
    expect((await call("update_entry", { ...newId(), id: 1, food_id: 2 })).text).toContain("food_id bilinmeyen alan");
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
