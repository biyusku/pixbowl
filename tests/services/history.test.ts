import { beforeEach, describe, expect, test } from "vitest";
import type { Db } from "../../src/server/db/client.ts";
import { openTestDatabase } from "../database.ts";
import { createEntries, deleteEntry, listEntries, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { getHistory, type HistoryChange, listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { freeEntry, libraryEntry, problemsOf, PUMPKIN_SEEDS } from "./helpers.ts";

// 19 Aralık 2026, 20:30 (İstanbul).
const NOW = new Date("2026-12-19T17:30:00Z");
const claude = { actor: "claude" as const, now: NOW };
const manual = { actor: "manual" as const, now: NOW };

let db: Db;
beforeEach(async () => {
  db = await openTestDatabase();
});

const history = (input = {}) => getHistory(db, input, NOW);
const latest = async () => (await history()).changes[0] as HistoryChange;
const changed = async () => Object.fromEntries((await latest()).changed.map(({ field, before, after }) => [field, [before, after]]));
const values = async () => Object.fromEntries((await latest()).values.map(({ field, value }) => [field, value]));
const addFree = (over: object = {}) => createEntries(db, claude, { entries: [freeEntry(over)] });
const target = (amount: number | null, valid_from = "2026-12-19", type: "min" | "max" | "around" = "max") =>
  setTargets(db, manual, { targets: [{ nutrient_key: "sodium", amount, type, valid_from }] });

describe("kayıtlar", () => {
  test("eklenen kaydın bilinen değerleri gelir; bilinmeyen ve iç alanlar gelmez", async () => {
    await addFree({ eaten_at: "2026-12-19T13:10:00+03:00", grams: 200, note: "bol limonlu", nutrients: { energy: 180.4, iron: null } });
    expect(await latest()).toEqual({
      id: 1,
      at: NOW.toISOString(),
      day: "2026-12-19",
      time: "20:30",
      actor: "claude",
      entity: "entry",
      action: "create",
      subject: { name: "Mercimek çorbası", unit: null, day: "2026-12-19" },
      changed: [],
      values: [
        { field: "grams", value: 200 },
        { field: "meal", value: "lunch" },
        { field: "day", value: "2026-12-19" },
        { field: "time", value: "13:10" },
        { field: "nutrients.energy", value: 180 },
        { field: "name", value: "Mercimek çorbası" },
        { field: "note", value: "bol limonlu" },
        { field: "confidence", value: "medium" },
        { field: "source", value: "general_estimate" },
      ],
    });
  });

  test("gram düzeltilince en başta gram, ardından besinler gelir; değerler Bugün'dekiyle aynı yuvarlanır", async () => {
    await createFood(db, manual, PUMPKIN_SEEDS);
    await createEntries(db, claude, { entries: [libraryEntry({ grams: 33.3 })] });
    const before = (await listEntries(db, { date_from: "2026-12-19" })).entries[0]!;
    await updateEntry(db, manual, { id: 1, grams: 77.777 });
    const after = (await listEntries(db, { date_from: "2026-12-19" })).entries[0]!;

    expect(await latest()).toMatchObject({ actor: "manual", action: "update", values: [] });
    expect((await latest()).changed[0]).toEqual({ field: "grams", before: 33.3, after: 77.78 });
    expect(await changed()).toEqual({
      grams: [before.grams, after.grams],
      ...Object.fromEntries(Object.keys(after.nutrients).map((key) => [`nutrients.${key}`, [before.nutrients[key], after.nutrients[key]]])),
    });
    // Günlükteki değer yuvarlanmamıştır.
    expect(((await listChanges(db)).changes[0]!.after!.nutrients as Record<string, number>).energy).not.toBe(after.nutrients.energy);
  });

  test("yuvarlanınca aynı çıkan alan değişmiş sayılmaz", async () => {
    await addFree({ nutrients: { energy: 180.1, protein: 9 } });
    await updateEntry(db, manual, { id: 1, nutrients: { energy: 180.4 }, note: "ölçtüm" });
    expect(await changed()).toEqual({ note: [null, "ölçtüm"] });
    // Görünen hiçbir şey değişmediyse satır yine vardır, uydurma fark yazmaz.
    await updateEntry(db, manual, { id: 1, nutrients: { energy: 180.2 } });
    expect(await latest()).toMatchObject({ action: "update", changed: [], values: [] });
  });

  test("bilinmeyen değer null'dır, sıfır değil; sıfır da sıfır kalır", async () => {
    await addFree({ nutrients: { energy: 180, water: 0, iron: 2 } });
    await updateEntry(db, claude, { id: 1, nutrients: { iron: null, water: null, sodium: 0 } });
    expect(await changed()).toEqual({ "nutrients.iron": [2, null], "nutrients.water": [0, null], "nutrients.sodium": [null, 0] });
  });

  test("kabuğuyla tartım: yenen gram yalnızca orada görünür", async () => {
    await createFood(db, manual, PUMPKIN_SEEDS);
    await createEntries(db, claude, { entries: [libraryEntry({ grams: 80 })] });
    expect(await values()).toMatchObject({ grams: 80 });
    expect(await values()).not.toHaveProperty("edible_grams");
    await updateEntry(db, manual, { id: 1, grams_basis: "with_shell" });
    expect(await changed()).toMatchObject({ edible_grams: [80, 56], grams_basis: ["eaten", "with_shell"] });
    await deleteEntry(db, manual, { id: 1 });
    expect(await values()).toMatchObject({ grams: 80, edible_grams: 56, grams_basis: "with_shell" });
  });

  test("silme ve geri getirme kaydın değerleriyle gelir, silinme zamanı görünmez", async () => {
    await addFree();
    await deleteEntry(db, manual, { id: 1 });
    await restoreEntry(db, claude, { id: 1 });
    const [restored, removed] = (await history()).changes;
    expect([removed!.actor, removed!.action, restored!.actor, restored!.action]).toEqual(["manual", "delete", "claude", "restore"]);
    for (const change of [restored!, removed!]) {
      expect(change.changed).toEqual([]);
      expect(change.values).toContainEqual({ field: "nutrients.energy", value: 180 });
    }
  });

  test("başka güne taşınan kaydın eski satırı da kaydın bugünkü gününü gösterir", async () => {
    await addFree({ eaten_at: "2026-12-19T01:20:00+03:00" });
    expect((await latest()).subject.day).toBe("2026-12-18");
    await updateEntry(db, manual, { id: 1, eaten_at: "2026-12-17T13:00:00+03:00" });
    expect(await changed()).toEqual({ day: ["2026-12-18", "2026-12-17"], time: ["01:20", "13:00"] });
    expect((await history()).changes.map(({ subject }) => subject.day)).toEqual(["2026-12-17", "2026-12-17"]);
  });
});

test("yiyecek: 100 gramdaki değerler yuvarlanır, yenebilir oran dışarı çıkmaz", async () => {
  await createFood(db, claude, PUMPKIN_SEEDS);
  expect(await latest()).toMatchObject({ entity: "food", action: "create", subject: { name: "Kabak çekirdeği", day: null } });
  expect(await values()).toMatchObject({ "nutrients.energy": 574, default_portion_g: 30, aliases: ["kabuklu kavrulmuş çekirdek"], verified: false });
  await updateFood(db, manual, { id: 1, nutrients_per_100g: { energy: 560.6 }, aliases: [], edible_ratio: 0.6 });
  expect(await changed()).toEqual({ "nutrients.energy": [574, 561], aliases: [["kabuklu kavrulmuş çekirdek"], null] });
});

describe("hedefler", () => {
  test("yeni günden başlayan hedefte önceki değer uydurulmaz", async () => {
    await target(2300, "2026-12-01");
    await target(2000);
    expect(await latest()).toMatchObject({
      entity: "target",
      action: "create",
      subject: { name: "Sodyum", unit: "mg", day: "2026-12-19" },
      changed: [],
      values: [
        { field: "target", value: { amount: 2000, type: "max" } },
        { field: "valid_from", value: "2026-12-19" },
      ],
    });
  });

  test("aynı günün hedefi düzeltilince önceki ve sonraki, türüyle birlikte gelir", async () => {
    await target(2300);
    await target(2000, "2026-12-19", "around");
    expect(await latest()).toMatchObject({ action: "update", values: [] });
    expect(await changed()).toEqual({ target: [{ amount: 2300, type: "max" }, { amount: 2000, type: "around" }] });
  });

  test("kaldırılan ve ileri tarihli hedef anlaşılır", async () => {
    await target(2000);
    await target(null);
    expect(await changed()).toEqual({ target: [{ amount: 2000, type: "max" }, null] });
    await target(null, "2027-01-01");
    expect(await latest()).toMatchObject({ day: "2026-12-19", subject: { day: "2027-01-01" } });
    expect(await values()).toEqual({ target: null, valid_from: "2027-01-01" });
  });
});

test("profil: yalnızca değişen alanlar", async () => {
  await updateProfile(db, claude, { weight_kg: 78, sex: "male" });
  await updateProfile(db, manual, { weight_kg: 76.004, sex: "male", day_start: "05:00" });
  expect(await latest()).toMatchObject({ entity: "profile", action: "update", subject: { name: null, unit: null, day: null } });
  expect((await latest()).changed).toEqual([
    { field: "weight_kg", before: 78, after: 76 },
    { field: "day_start", before: "04:00", after: "05:00" },
  ]);
});

test("gün sınırından önce yapılan iş önceki günündür; saat profilin saat dilimindedir", async () => {
  const at = (now: string) => ({ actor: "manual" as const, now: new Date(now) });
  await createEntries(db, at("2026-12-19T00:30:00Z"), { entries: [freeEntry()] });
  await createEntries(db, at("2026-12-19T01:00:00Z"), { entries: [freeEntry()] });
  expect((await history()).changes.map(({ day, time }) => [day, time])).toEqual([["2026-12-19", "04:00"], ["2026-12-18", "03:30"]]);
  expect((await getHistory(db, {}, new Date("2026-12-19T00:59:00Z"))).today).toBe("2026-12-18");
  await updateProfile(db, manual, { time_zone: "America/New_York", day_start: "00:00" });
  expect((await history()).changes.slice(1).map(({ day, time }) => [day, time])).toEqual([["2026-12-18", "20:00"], ["2026-12-18", "19:30"]]);
});

test("sayfalar boşluksuz ve yinelemesiz ilerler, en yenisi başta", async () => {
  for (let count = 0; count < 5; count++) await addFree();
  const ids: number[] = [];
  let before_id: number | undefined;
  do {
    const page = await history({ limit: 2, before_id });
    ids.push(...page.changes.map(({ id }) => id));
    before_id = page.next_before_id ?? undefined;
  } while (before_id);
  expect(ids).toEqual([5, 4, 3, 2, 1]);
  expect(await problemsOf(() => history({ limit: 0 }))).toMatchObject([{ field: "limit" }]);
  expect(await problemsOf(() => history({ entity: "entry" }))).toMatchObject([{ field: "entity" }]);
});

test("hiçbir değişiklikte iç alan yoktur", async () => {
  await createFood(db, claude, PUMPKIN_SEEDS);
  await createEntries(db, claude, { entries: [libraryEntry(), freeEntry()] });
  await updateFood(db, claude, { id: 1, edible_ratio: 0.5 });
  await updateEntry(db, manual, { id: 1, grams: 90, grams_basis: "with_shell" });
  await deleteEntry(db, manual, { id: 1 });
  await restoreEntry(db, manual, { id: 1 });
  await target(2000);
  const fields = (await history()).changes.flatMap(({ changed, values }) => [...changed, ...values].map(({ field }) => field));
  expect(fields.length).toBeGreaterThan(30);
  for (const name of ["id", "food_id", "created_by", "edible_ratio", "deleted_at", "eaten_at", "nutrient_key"]) expect(fields).not.toContain(name);
});
