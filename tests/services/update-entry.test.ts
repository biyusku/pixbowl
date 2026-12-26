import { describe, expect, test } from "vitest";
import { openTestUser } from "../database.ts";
import { createEntries, updateEntry } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { entriesById, errorOf, freeEntry, libraryEntry, problemsOf, PUMPKIN_SEEDS } from "./helpers.ts";

const claude = { actor: "claude" as const };
const manual = { actor: "manual" as const };
const withFree = async (over: object = {}) => {
  const me = await openTestUser();
  await createEntries(me, claude, { entries: [freeEntry(over)] });
  return me;
};
const withLibrary = async (over: object = {}, food: object = {}) => {
  const me = await openTestUser();
  await createFood(me, claude, { ...PUMPKIN_SEEDS, ...food });
  await createEntries(me, claude, { entries: [libraryEntry(over)] });
  return me;
};

describe("kayıt düzeltme", () => {
  test("yalnızca verilen alanlar ve besinler değişir, geçmişe yazılır", async () => {
    const me = await withFree({ note: "ev yapımı", nutrients: { energy: 180, protein: 9, iron: 2 } });
    const [before] = await entriesById(me, [1]);
    const { entry } = await updateEntry(me, manual, {
      id: 1,
      meal: "dinner",
      note: null,
      nutrients: { energy: 200, iron: null, zinc: 1 },
    });
    const after = { ...before, meal: "dinner", note: null, nutrients: { energy: 200, protein: 9, zinc: 1 } };
    expect(entry).toEqual({ ...after, precise_nutrients: after.nutrients });
    expect(entry.created_by).toBe("claude");
    expect((await listChanges(me)).changes[0]).toEqual(expect.objectContaining({ action: "update", actor: "manual", before, after }));
  });

  test("gün değişirse iki günün de özeti döner", async () => {
    const me = await withFree({ eaten_at: "2026-12-19" });
    const { entry, day_summaries } = await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-19T03:00:00+03:00" });
    expect(entry).toMatchObject({ day: "2026-12-18", eaten_at: "2026-12-19T03:00:00+03:00" });
    expect(day_summaries.map((summary) => [summary.date_from, summary.entry_count])).toEqual([
      ["2026-12-18", 1],
      ["2026-12-19", 0],
    ]);
  });

  test("gün sınırı değişmiş olsa da kayıt, saati aynı takvim gününde düzelse bile günde kalır", async () => {
    const me = await withFree({ eaten_at: "2026-12-20T04:30:00+03:00" });
    await updateProfile(me, claude, { day_start: "05:00" });
    expect((await updateEntry(me, claude, { id: 1, note: "x" })).entry.day).toBe("2026-12-20");
    expect((await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20T01:30:00Z" })).entry.day).toBe("2026-12-20");
    expect((await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20T04:40:00+03:00" })).entry.day).toBe("2026-12-20");
    // Başka takvim gününe taşınınca gün, yeni sınırla bulunur.
    expect((await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-21T04:40:00+03:00" })).entry.day).toBe("2026-12-20");
    expect((await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20T04:40:00+03:00" })).entry.day).toBe("2026-12-19");
  });

  test.each([
    [{ id: 99, note: "x" }, "not_found", "id"],
    [{ id: 1 }, "invalid_input", "girdi"],
    [{ id: 1, grams: 0 }, "invalid_input", "grams"],
    [{ id: 1, nutrients: { kalori: 1 } }, "invalid_input", "nutrients.kalori"],
    [{ id: 1, nutrients: { energy: -1 } }, "invalid_input", "nutrients.energy"],
    [{ id: 1, food_id: 2 }, "invalid_input", "food_id"],
    [{ id: 1, grams: 10, grams_basis: "with_shell" }, "invalid_input", "grams_basis"],
    [{ id: 1, portions: 2 }, "invalid_input", "portions"],
  ])("geçersiz düzeltme bir şey yazmaz: %j", async (input, code, field) => {
    const me = await withFree();
    const before = await entriesById(me, [1]);
    const error = await errorOf(() => updateEntry(me, claude, input as never));
    expect([error.code, error.problems[0]?.field]).toEqual([code, field]);
    expect(await entriesById(me, [1])).toEqual(before);
    expect((await listChanges(me)).changes).toHaveLength(1);
  });

  test("aynı client_request_id ikinci kez yazmaz", async () => {
    const me = await withFree();
    const context = { ...claude, client_request_id: "duzelt-1" };
    const first = await updateEntry(me, context, { id: 1, note: "a" });
    await updateEntry(me, claude, { id: 1, note: "b" });
    expect(await updateEntry(me, context, { id: 1, note: "a" })).toEqual(first);
    expect((await entriesById(me, [1]))[0]?.note).toBe("b");
  });
});

test("aralık dışı gün reddedilir ve kayıt değişmez", async () => {
  const me = await withFree();
  expect(await problemsOf(() => updateEntry(me, claude, { id: 1, eaten_at: "2206-12-19" }))).toMatchObject([
    { position: null, field: "eaten_at", expected: expect.stringContaining("2000-01-01 ile") },
  ]);
  expect((await entriesById(me, [1]))[0]?.day).toBe("2026-12-19");
});

describe("gram değişince", () => {
  test("kütüphane kaydı kendi kopyasından hesaplanır, yiyeceğin yeni değerleri girmez", async () => {
    const me = await withLibrary({ grams: 80 });
    await updateFood(me, claude, { id: 1, edible_ratio: 0.5, nutrients_per_100g: { energy: 1, protein: 1, iron: 50 } });
    expect((await updateEntry(me, claude, { id: 1, grams: 40 })).entry).toMatchObject({
      grams: 40,
      edible_grams: 40,
      nutrients: { energy: 230, protein: 12, fat: 20, magnesium: 220, sodium: 7 },
    });
    // Tartım biçimi düzeltilince de kayıt anındaki 0,70 oranı kullanılır, sonradan yazılan 0,50 değil.
    expect((await updateEntry(me, claude, { id: 1, grams: 80, grams_basis: "with_shell" })).entry).toMatchObject({
      edible_grams: 56,
      edible_ratio: 0.7,
      nutrients: { energy: 321, protein: 17 },
    });
    expect((await updateEntry(me, claude, { id: 1, grams_basis: "eaten" })).entry).toMatchObject({
      grams: 80,
      edible_grams: 80,
      nutrients: { energy: 459, protein: 24 },
    });
    expect((await entriesById(me, [1]))[0]?.nutrients).not.toHaveProperty("iron");
  });

  test("porsiyon yiyeceğin şimdiki porsiyonudur; besinler yine kaydın kendi kopyasından ölçeklenir", async () => {
    const me = await withLibrary({ grams: 80, grams_basis: "with_shell" });
    await updateFood(me, claude, { id: 1, default_portion_g: 40, edible_ratio: 0.5, nutrients_per_100g: { energy: 1 } });
    // Porsiyon yenen gramdır: kabuklu tartılmış kayıt da yenen grama geçer.
    expect((await updateEntry(me, claude, { id: 1, portions: 0.5 })).entry).toMatchObject({
      grams: 20,
      grams_basis: "eaten",
      edible_grams: 20,
      edible_ratio: 0.7,
      precise_nutrients: { energy: 114.8, protein: 6 },
    });
    expect((await updateEntry(me, claude, { id: 1, portions: 2, grams_basis: "eaten" })).entry).toMatchObject({ grams: 80, precise_nutrients: { energy: 459.2 } });
  });

  test("porsiyon tek başına verilir; tanımlı değilse kayıt değişmez", async () => {
    const me = await withLibrary({}, { default_portion_g: null });
    const problems = (patch: object) => problemsOf(() => updateEntry(me, claude, { id: 1, ...patch }));
    expect(await problems({ portions: 1, grams: 10 })).toMatchObject([{ field: "portions", expected: expect.stringContaining("grams ile birlikte verilmemeli") }]);
    expect(await problems({ portions: 1, grams_basis: "with_shell" })).toMatchObject([{ field: "grams_basis" }]);
    expect(await problems({ portions: 1 })).toMatchObject([{ field: "portions", expected: expect.stringContaining("porsiyonu tanımlı değil") }]);
    expect((await entriesById(me, [1]))[0]?.grams).toBe(80);
  });

  test("gramla birlikte verilen besin, yeni gramın değeri sayılır", async () => {
    const { nutrients } = (await updateEntry(await withLibrary({ grams: 80 }), claude, { id: 1, grams: 40, nutrients: { protein: 13 } })).entry;
    expect(nutrients).toMatchObject({ energy: 230, protein: 13 });
  });

  test("oranı bilinmeyen yiyeceğin kaydı kabukluya çevrilemez", async () => {
    const me = await withLibrary({}, { edible_ratio: null });
    expect((await problemsOf(() => updateEntry(me, claude, { id: 1, grams_basis: "with_shell" })))[0]?.field).toBe("grams_basis");
  });

  test("ölçeklenen değer anlamsız büyüyemez", async () => {
    const me = await withLibrary({ grams: 1e-300 });
    await updateEntry(me, claude, { id: 1, nutrients: { energy: 500 } });
    expect(await problemsOf(() => updateEntry(me, claude, { id: 1, grams: 100 }))).toMatchObject([{ field: "grams", received: 100 }]);
  });

  test("serbest kaydın besinleri değişmez, uyarı döner", async () => {
    const me = await withFree({ grams: 100 });
    const { entry, warnings } = await updateEntry(me, claude, { id: 1, grams: 200 });
    expect(entry).toMatchObject({ grams: 200, edible_grams: 200, nutrients: { energy: 180, protein: 9 } });
    expect(warnings).toMatchObject([{ code: "nutrients_unchanged", field: "grams", received: 200 }]);
    expect((await updateEntry(me, claude, { id: 1, grams: 300, nutrients: { energy: 540 } })).warnings).toEqual([]);
  });
});

test("sıra dışı değer uyarısı yalnızca o değer değişince döner", async () => {
  const me = await withFree();
  expect((await updateEntry(me, claude, { id: 1, nutrients: { energy: 3500 } })).warnings).toMatchObject([{ code: "high_energy" }]);
  expect((await updateEntry(me, claude, { id: 1, note: "doğru" })).warnings).toEqual([]);
});
