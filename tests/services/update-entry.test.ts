import { describe, expect, test } from "vitest";
import { openTestDatabase } from "../database.ts";
import { createEntries, readEntries, updateEntry } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { errorOf, freeEntry, libraryEntry, PUMPKIN_SEEDS, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };
const manual = { actor: "manual" as const };
const withFree = async (over: object = {}) => {
  const db = await openTestDatabase();
  await createEntries(db, claude, { entries: [freeEntry(over)] });
  return db;
};
const withLibrary = async (over: object = {}, food: object = {}) => {
  const db = await openTestDatabase();
  await createFood(db, claude, { ...PUMPKIN_SEEDS, ...food });
  await createEntries(db, claude, { entries: [libraryEntry(over)] });
  return db;
};

describe("kayıt düzeltme", () => {
  test("yalnızca verilen alanlar ve besinler değişir, geçmişe yazılır", async () => {
    const db = await withFree({ note: "ev yapımı", nutrients: { energy: 180, protein: 9, iron: 2 } });
    const [before] = await readEntries(db, [1]);
    const { entry } = await updateEntry(db, manual, {
      id: 1,
      meal: "dinner",
      note: null,
      nutrients: { energy: 200, iron: null, zinc: 1 },
    });
    expect(entry).toEqual({ ...before, meal: "dinner", note: null, nutrients: { energy: 200, protein: 9, zinc: 1 } });
    expect(entry.created_by).toBe("claude");
    expect((await listChanges(db)).changes[0]).toMatchObject({ action: "update", actor: "manual", before, after: entry });
  });

  test("gün değişirse iki günün de özeti döner", async () => {
    const db = await withFree({ eaten_at: "2026-12-19" });
    const { entry, day_summaries } = await updateEntry(db, claude, { id: 1, eaten_at: "2026-12-19T03:00:00+03:00" });
    expect(entry).toMatchObject({ day: "2026-12-18", eaten_at: "2026-12-19T03:00:00+03:00" });
    expect(day_summaries.map((summary) => [summary.date_from, summary.entry_count])).toEqual([
      ["2026-12-18", 1],
      ["2026-12-19", 0],
    ]);
  });

  test("gün sınırı değişmiş olsa da başka alanı düzeltmek ya da aynı saati yeniden göndermek günü değiştirmez", async () => {
    const db = await withFree({ eaten_at: "2026-12-20T04:30:00+03:00" });
    await updateProfile(db, claude, { day_start: "05:00" });
    expect((await updateEntry(db, claude, { id: 1, note: "x" })).entry.day).toBe("2026-12-20");
    expect((await updateEntry(db, claude, { id: 1, eaten_at: "2026-12-20T01:30:00Z" })).entry.day).toBe("2026-12-20");
    expect((await updateEntry(db, claude, { id: 1, eaten_at: "2026-12-20T04:40:00+03:00" })).entry.day).toBe("2026-12-19");
  });

  test.each([
    [{ id: 99, note: "x" }, "not_found", "id"],
    [{ id: 1 }, "invalid_input", "girdi"],
    [{ id: 1, grams: 0 }, "invalid_input", "grams"],
    [{ id: 1, nutrients: { kalori: 1 } }, "invalid_input", "nutrients.kalori"],
    [{ id: 1, nutrients: { energy: -1 } }, "invalid_input", "nutrients.energy"],
    [{ id: 1, food_id: 2 }, "invalid_input", "food_id"],
    [{ id: 1, grams: 10, grams_basis: "with_shell" }, "invalid_input", "grams_basis"],
  ])("geçersiz düzeltme bir şey yazmaz: %j", async (input, code, field) => {
    const db = await withFree();
    const before = await readEntries(db, [1]);
    const error = await errorOf(() => updateEntry(db, claude, input as never));
    expect([error.code, error.problems[0]?.field]).toEqual([code, field]);
    expect(await readEntries(db, [1])).toEqual(before);
    expect((await listChanges(db)).changes).toHaveLength(1);
  });

  test("aynı client_request_id ikinci kez yazmaz", async () => {
    const db = await withFree();
    const context = { ...claude, client_request_id: "duzelt-1" };
    const first = await updateEntry(db, context, { id: 1, note: "a" });
    await updateEntry(db, claude, { id: 1, note: "b" });
    expect(await updateEntry(db, context, { id: 1, note: "a" })).toEqual(first);
    expect((await readEntries(db, [1]))[0]?.note).toBe("b");
  });
});

test("aralık dışı gün reddedilir ve kayıt değişmez", async () => {
  const db = await withFree();
  expect(await problemsOf(() => updateEntry(db, claude, { id: 1, eaten_at: "2206-12-19" }))).toMatchObject([
    { position: null, field: "eaten_at", expected: expect.stringContaining("2000-01-01 ile") },
  ]);
  expect((await readEntries(db, [1]))[0]?.day).toBe("2026-12-19");
});

describe("gram değişince", () => {
  test("kütüphane kaydı kendi kopyasından hesaplanır, yiyeceğin yeni değerleri girmez", async () => {
    const db = await withLibrary({ grams: 80 });
    await updateFood(db, claude, { id: 1, edible_ratio: 0.5, nutrients_per_100g: { energy: 1, protein: 1, iron: 50 } });
    expect((await updateEntry(db, claude, { id: 1, grams: 40 })).entry).toMatchObject({
      grams: 40,
      edible_grams: 40,
      nutrients: { energy: 230, protein: 12, fat: 20, magnesium: 220, sodium: 7 },
    });
    // Tartım biçimi düzeltilince de kayıt anındaki 0,70 oranı kullanılır, sonradan yazılan 0,50 değil.
    expect((await updateEntry(db, claude, { id: 1, grams: 80, grams_basis: "with_shell" })).entry).toMatchObject({
      edible_grams: 56,
      edible_ratio: 0.7,
      nutrients: { energy: 321, protein: 17 },
    });
    expect((await updateEntry(db, claude, { id: 1, grams_basis: "eaten" })).entry).toMatchObject({
      grams: 80,
      edible_grams: 80,
      nutrients: { energy: 459, protein: 24 },
    });
    expect((await readEntries(db, [1]))[0]?.nutrients).not.toHaveProperty("iron");
  });

  test("gramla birlikte verilen besin, yeni gramın değeri sayılır", async () => {
    const { nutrients } = (await updateEntry(await withLibrary({ grams: 80 }), claude, { id: 1, grams: 40, nutrients: { protein: 13 } })).entry;
    expect(nutrients).toMatchObject({ energy: 230, protein: 13 });
  });

  test("oranı bilinmeyen yiyeceğin kaydı kabukluya çevrilemez", async () => {
    const db = await withLibrary({}, { edible_ratio: null });
    expect((await problemsOf(() => updateEntry(db, claude, { id: 1, grams_basis: "with_shell" })))[0]?.field).toBe("grams_basis");
  });

  test("ölçeklenen değer anlamsız büyüyemez", async () => {
    const db = await withLibrary({ grams: 1e-300 });
    await updateEntry(db, claude, { id: 1, nutrients: { energy: 500 } });
    expect(await problemsOf(() => updateEntry(db, claude, { id: 1, grams: 100 }))).toMatchObject([{ field: "grams", received: 100 }]);
  });

  test("serbest kaydın besinleri değişmez, uyarı döner", async () => {
    const db = await withFree({ grams: 100 });
    const { entry, warnings } = await updateEntry(db, claude, { id: 1, grams: 200 });
    expect(entry).toMatchObject({ grams: 200, edible_grams: 200, nutrients: { energy: 180, protein: 9 } });
    expect(warnings).toMatchObject([{ code: "nutrients_unchanged", field: "grams", received: 200 }]);
    expect((await updateEntry(db, claude, { id: 1, grams: 300, nutrients: { energy: 540 } })).warnings).toEqual([]);
  });
});

test("sıra dışı değer uyarısı yalnızca o değer değişince döner", async () => {
  const db = await withFree();
  expect((await updateEntry(db, claude, { id: 1, nutrients: { energy: 3500 } })).warnings).toMatchObject([{ code: "high_energy" }]);
  expect((await updateEntry(db, claude, { id: 1, note: "doğru" })).warnings).toEqual([]);
});
