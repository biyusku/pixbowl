/** Elle seçilen gün: saat olduğu gibi kalır, kayıt istenen güne yazılır. Gün verilmeyen kaydın kuralı entries.test.ts'tedir. */
import { describe, expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries, updateEntry } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { openTestUser } from "../database.ts";
import { entriesById, freeEntry, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const, now: new Date("2026-12-20T12:00:00Z") };
/** Gün 04:00'te başlar: 20'sinin 03:30'u kuralla 19'udur. */
const NIGHT = "2026-12-20T03:30:00+03:00";
const energyOn = async (me: UserDb, date: string) => (await getSummary(me, { period: "day", date })).nutrients[0]?.total;
const placeOf = async (me: UserDb) => (await entriesById(me, [1])).map(({ day, eaten_at }) => [day, eaten_at])[0];

async function withEntry(over: object) {
  const me = await openTestUser();
  await createEntries(me, claude, { entries: [freeEntry(over)] });
  return me;
}

describe("yazarken", () => {
  test("03:30'da yenen istenen güne yazılır, saati değişmez; yemek o günün toplamındadır, öteki günde yoktur", async () => {
    const me = await openTestUser();
    const { entries, day_summaries } = await createEntries(me, claude, { entries: [freeEntry({ eaten_at: NIGHT, day: "2026-12-20" })] });
    expect(entries).toMatchObject([{ day: "2026-12-20", eaten_at: NIGHT }]);
    expect(day_summaries.map(({ date_from }) => date_from)).toEqual(["2026-12-20"]);
    expect([await energyOn(me, "2026-12-19"), await energyOn(me, "2026-12-20")]).toEqual([null, 180]);
  });

  test.each([
    ["kuralın gününe", NIGHT, "2026-12-19"],
    ["bir gün sonraya", "2026-12-19T23:50:00+03:00", "2026-12-20"],
    ["bir gün önceye", "2026-12-19T09:00:00+03:00", "2026-12-18"],
    // Profilin diliminde ayın 20'sidir, yazıldığı farkta 19'u.
    ["takvim günü profilin dilimindedir", "2026-12-19T22:30:00Z", "2026-12-21"],
    ["saatsiz kayıtta aynı gün", "2026-12-19", "2026-12-19"],
  ])("%s yazılabilir", async (_name, eaten_at, day) => {
    expect((await placeOf(await withEntry({ eaten_at, day })))?.[0]).toBe(day);
  });

  test.each([
    ["iki gün ötesi", NIGHT, "2026-12-22", "yendiği takvim gününden (2026-12-20) en çok bir gün uzak olmalı"],
    ["iki gün öncesi", NIGHT, "2026-12-18", "yendiği takvim gününden (2026-12-20) en çok bir gün uzak olmalı"],
    ["UTC'de bir, profilin diliminde iki gün önce", "2026-12-19T22:30:00Z", "2026-12-18", "yendiği takvim gününden (2026-12-20) en çok bir gün uzak olmalı"],
    ["saatsiz kayda başka gün", "2026-12-20", "2026-12-19", "eaten_at ile aynı gün olmalı (2026-12-20): saatsiz kayıtta tek gün vardır"],
    ["bir yıldan ilerisi", "2027-12-20T12:00:00+03:00", "2027-12-21", "2000-01-01 ile 2027-12-20 arasında bir gün olmalı"],
  ])("%s reddedilir", async (_name, eaten_at, day, expected) => {
    const me = await openTestUser();
    const run = () => createEntries(me, claude, { entries: [freeEntry(), freeEntry({ eaten_at, day })] });
    expect(await problemsOf(run)).toMatchObject([{ position: 2, field: "day", received: day, expected }]);
    expect(await entriesById(me, [1, 2])).toEqual([]);
  });

  test.each([null, "", "20.12.2026", "2026-02-30", NIGHT])("gün olmayan değer reddedilir: %j", async (day) => {
    const me = await openTestUser();
    const run = () => createEntries(me, claude, { entries: [freeEntry({ eaten_at: NIGHT, day })] });
    expect((await problemsOf(run))[0]).toMatchObject({ position: 1, field: "day" });
  });

  test("ileri ve eski gün uyarısı seçilen güne bakar", async () => {
    const me = await openTestUser();
    const { warnings } = await createEntries(me, claude, {
      entries: [
        freeEntry({ eaten_at: "2026-12-20T14:00:00+03:00", day: "2026-12-21" }),
        freeEntry({ eaten_at: "2026-12-21T02:00:00+03:00", day: "2026-12-20" }),
        freeEntry({ eaten_at: "2026-06-20T14:00:00+03:00", day: "2026-06-19" }),
      ],
    });
    expect(warnings.map(({ code, position }) => [code, position])).toEqual([["future_day", 1], ["old_day", 3]]);
  });
});

describe("düzeltirken", () => {
  test("yalnızca gün verilirse gün değişir, saat kalır; iki günün özeti döner ve geçmişe yazılır", async () => {
    const me = await withEntry({ eaten_at: NIGHT });
    const { entry, day_summaries } = await updateEntry(me, claude, { id: 1, day: "2026-12-20" });
    expect(entry).toMatchObject({ day: "2026-12-20", eaten_at: NIGHT });
    expect(day_summaries.map(({ date_from, entry_count }) => [date_from, entry_count])).toEqual([["2026-12-19", 0], ["2026-12-20", 1]]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ before: { day: "2026-12-19", eaten_at: NIGHT }, after: { day: "2026-12-20", eaten_at: NIGHT } });
  });

  test("saatsiz kaydın günü de değişir", async () => {
    const me = await withEntry({ eaten_at: "2026-12-19" });
    await updateEntry(me, claude, { id: 1, day: "2026-12-10" });
    expect(await placeOf(me)).toEqual(["2026-12-10", null]);
  });

  test.each([
    ["aynı takvim gününde: seçilen gün kalır", "2026-12-20T03:40:00+03:00", "2026-12-20"],
    ["başka yazımla aynı takvim günü: kalır", "2026-12-20T00:40:00Z", "2026-12-20"],
    ["ertesi gece: gün yeniden bulunur", "2026-12-21T03:30:00+03:00", "2026-12-20"],
    ["önceki gece: gün yeniden bulunur", "2026-12-19T03:30:00+03:00", "2026-12-18"],
    ["başka günün öğleni: gün yeniden bulunur", "2026-12-18T13:00:00+03:00", "2026-12-18"],
    ["saat kalkar: gün, yazılan gündür", "2026-12-18", "2026-12-18"],
  ])("elle seçilmiş günde yalnızca saat verilir, %s", async (_name, eaten_at, day) => {
    const me = await withEntry({ eaten_at: NIGHT, day: "2026-12-20" });
    await updateEntry(me, claude, { id: 1, eaten_at });
    expect(await placeOf(me)).toEqual([day, eaten_at.includes("T") ? eaten_at : null]);
  });

  test("gündüz yenip önceki güne yazılmış kayıt da saati düzelince yerinde kalır, saati kalkınca kalmaz", async () => {
    const me = await withEntry({ eaten_at: "2026-12-20T09:00:00+03:00", day: "2026-12-19" });
    await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20T10:00:00+03:00" });
    expect((await placeOf(me))?.[0]).toBe("2026-12-19");
    await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20" });
    expect(await placeOf(me)).toEqual(["2026-12-20", null]);
  });

  test("kuralla yazılmış kaydın saati değişince gün her zaman yeniden bulunur", async () => {
    const me = await withEntry({ eaten_at: NIGHT });
    await updateEntry(me, claude, { id: 1, eaten_at: "2026-12-20T04:30:00+03:00" });
    expect((await placeOf(me))?.[0]).toBe("2026-12-20");
    await updateEntry(me, claude, { id: 1, eaten_at: NIGHT });
    expect((await placeOf(me))?.[0]).toBe("2026-12-19");
  });

  test("saat ve gün birlikte verilir; aynı anı yeniden göndermek seçilen günü durdurmaz", async () => {
    const me = await withEntry({ eaten_at: "2026-12-18T20:00:00+03:00" });
    await updateEntry(me, claude, { id: 1, eaten_at: NIGHT, day: "2026-12-20" });
    expect(await placeOf(me)).toEqual(["2026-12-20", NIGHT]);
    await updateEntry(me, claude, { id: 1, eaten_at: NIGHT, day: "2026-12-19" });
    expect(await placeOf(me)).toEqual(["2026-12-19", NIGHT]);
  });

  test("elle seçilmiş kayda saat düzelirken verilen gün geçer", async () => {
    const me = await withEntry({ eaten_at: NIGHT, day: "2026-12-20" });
    const eaten_at = "2026-12-20T03:40:00+03:00";
    await updateEntry(me, claude, { id: 1, eaten_at, day: "2026-12-19" });
    expect(await placeOf(me)).toEqual(["2026-12-19", eaten_at]);
  });

  test("aynı an başka yazılışla gelirse kayıt değişmez, geçmişe satır düşmez", async () => {
    const me = await withEntry({ eaten_at: NIGHT });
    const before = await listChanges(me);
    await updateEntry(me, claude, { id: 1, eaten_at: new Date(NIGHT).toISOString() });
    expect(await placeOf(me)).toEqual(["2026-12-19", NIGHT]);
    expect(await listChanges(me)).toEqual(before);
  });

  test.each([
    ["saklı saatten uzak gün", { day: "2026-12-22" }],
    ["yeni saatten uzak gün", { eaten_at: "2026-12-18T13:00:00+03:00", day: "2026-12-20" }],
    ["saati kaldırırken başka gün", { eaten_at: "2026-12-20", day: "2026-12-19" }],
  ])("%s reddedilir, kayıt değişmez", async (_name, patch) => {
    const me = await withEntry({ eaten_at: NIGHT });
    expect(await problemsOf(() => updateEntry(me, claude, { id: 1, ...patch }))).toMatchObject([{ field: "day", received: patch.day }]);
    expect(await placeOf(me)).toEqual(["2026-12-19", NIGHT]);
  });

  test("takvim günü profilin o anki dilimiyle bulunur", async () => {
    const me = await withEntry({ eaten_at: NIGHT });
    // New York'ta aynı an 19'unun akşamıdır.
    await updateProfile(me, claude, { time_zone: "America/New_York" });
    expect(await problemsOf(() => updateEntry(me, claude, { id: 1, day: "2026-12-21" }))).toMatchObject([{ field: "day" }]);
    await updateEntry(me, claude, { id: 1, day: "2026-12-18" });
    expect((await placeOf(me))?.[0]).toBe("2026-12-18");
  });
});
