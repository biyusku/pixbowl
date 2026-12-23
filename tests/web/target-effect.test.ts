import { beforeEach, expect, test } from "vitest";
import type { Db } from "../../src/server/db/client.ts";
import { targets as targetRows } from "../../src/server/db/nutrition-schema.ts";
import { openTestDatabase } from "../database.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { getTargetHistory, setTargets } from "../../src/server/services/targets.ts";
import { addDays } from "../../src/web/format.ts";
import { effectOf, effectTexts, periodText } from "../../src/web/targets/effect.ts";

// Kaydetmeden önce söylenen etki, gerçekten olanla aynı mı (docs/parca-4c.md, ölçüt 5)? Hedef gerçek servisle
// yazılır; günlerin özetleri önce ve sonra okunur, değişen günler söylenenle karşılaştırılır.

const claude = { actor: "claude" as const };
const NOW = new Date("2026-12-19T17:30:00Z");
const TODAY = "2026-12-19";
const db: Db = await openTestDatabase();

const set = (valid_from: string, amount: number | null, type: "min" | "max" | "around" = "max") =>
  setTargets(db, claude, { targets: [{ nutrient_key: "water", amount, type, valid_from }] });
const past = () => getTargetHistory(db, { nutrient_key: "water" }, NOW);
const DAYS = Array.from({ length: 20 }, (_, index) => addDays("2026-12-05", index));
const targets = () =>
  Promise.all(
    DAYS.map(async (date) => {
      const { target } = (await getSummary(db, { date }, NOW)).nutrients.find(({ key }) => key === "water")!;
      return target ? `${target.type} ${target.amount}` : "yok";
    }),
  );
const texts = async (day: string, removes = false) => effectTexts(day, await past(), "ml", removes).map(({ text }) => text);

beforeEach(async () => {
  await db.delete(targetRows);
});

const HISTORIES: Record<string, [string, number | null][]> = {
  "hiç hedefi yok": [],
  "eski hedefi var": [["2026-12-08", 2000]],
  "geçmişte sonraki satırı var": [["2026-12-08", 2000], ["2026-12-14", 2300]],
  "geçmişte kaldırılmış": [["2026-12-08", 2000], ["2026-12-13", null]],
  "ileri tarihli satırı var": [["2026-12-08", 2000], ["2026-12-22", 2500]],
  "bugün başlayan satırı var": [["2026-12-08", 2000], ["2026-12-19", 2300]],
};

for (const [name, rows] of Object.entries(HISTORIES)) {
  for (const removes of [false, true]) {
    test.each(["2026-12-08", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-18", TODAY, "2026-12-21"])(
      `${name}, ${removes ? "kaldırma" : "yeni hedef"} %s: söylenen günler değişir, ötekiler değişmez`,
      async (day) => {
        for (const [from, amount] of rows) await set(from, amount);
        const { changed, replaces, next } = effectOf(day, await past());
        const before = await targets();
        const written = removes ? null : 1234;
        await set(day, written);
        const expected = DAYS.map((date, index) => {
          if (date > TODAY) return null;
          return changed && date >= changed.from && date <= changed.to ? (removes ? "yok" : "max 1234") : before[index]!;
        });
        const after = await targets();
        expect(DAYS.map((date, index) => (date > TODAY ? null : after[index]!))).toEqual(expected);
        // Sonraki satır ve sonrası olduğu gibi durur.
        if (next) expect(after.slice(DAYS.indexOf(next.valid_from))).toEqual(before.slice(DAYS.indexOf(next.valid_from)));
        expect((await past()).history).toHaveLength(rows.length + (replaces ? 0 : 1));
      },
    );
  }
}

test("bugünden başlayan hedefte söylenecek etki yoktur", async () => {
  await set("2026-12-08", 2000);
  expect(await texts(TODAY)).toEqual([]);
  expect(await texts("")).toEqual([]);
});

test("geçmiş gün: sonrası boşsa bugüne kadar, sonraki satır varsa yalnızca o satıra kadar", async () => {
  await set("2026-12-08", 2000);
  expect(effectTexts("2026-12-15", await past(), "ml")).toEqual([
    { text: "15 Aralık’tan bugüne kadarki günlerin özeti de bu hedefe göre değişir.", warn: true },
  ]);
  await set("2026-12-17", 2300);
  expect(await texts("2026-12-12")).toEqual([
    "Yalnızca 12 Aralık’tan 16 Aralık’a kadar (o gün dahil) günlerin özeti bu hedefe göre değişir.",
    "17 Aralık’ta başlayan hedef (en çok 2.300 ml) yerinde kalır.",
  ]);
  expect((await texts("2026-12-16"))[0]).toBe("Yalnızca 16 Aralık gününün özeti bu hedefe göre değişir.");
  expect((await texts("2025-11-30"))[0]).toBe("Yalnızca 30 Kasım 2025 gününden 7 Aralık’a kadar (o gün dahil) günlerin özeti bu hedefe göre değişir.");
});

test("aynı günde satır varsa yerine geçeceği söylenir", async () => {
  await set("2026-12-08", 2000);
  expect(await texts("2026-12-08")).toEqual([
    "8 Aralık’tan bugüne kadarki günlerin özeti de bu hedefe göre değişir.",
    "8 Aralık’ta başlayan hedefin (en çok 2.000 ml) yerine geçer.",
  ]);
  await set(TODAY, 2100, "min");
  expect(await texts(TODAY)).toEqual(["Bugün başlayan hedefin (en az 2.100 ml) yerine geçer."]);
  await set(TODAY, null);
  expect(await texts(TODAY)).toEqual(["Hedef bugün kaldırılmıştı; onun yerine geçer."]);
});

test("ileri gün: o güne kadar bir şey değişmez; ileri tarihli satır söylenir", async () => {
  expect(await texts("2026-12-25")).toEqual(["Bu hedef 25 Aralık’ta başlar; o güne kadar bir şey değişmez."]);
  await set("2026-12-28", 2500);
  expect(await texts(TODAY)).toEqual(["28 Aralık’ta başlayacak hedef (en çok 2.500 ml) yerinde kalır."]);
  await set("2026-12-28", null);
  expect(await texts(TODAY)).toEqual(["28 Aralık’tan sonrası hedefsiz kalır."]);
});

test("kaldırma: hangi günlerin hedefsiz olacağı söylenir", async () => {
  await set("2026-12-08", 2000);
  expect(await texts(TODAY, true)).toEqual([]);
  expect(await texts("2026-12-15", true)).toEqual(["15 Aralık’tan bugüne kadarki günler de hedefsiz olur."]);
  await set("2026-12-17", 2300);
  expect((await texts("2026-12-16", true))[0]).toBe("Yalnızca 16 Aralık günü hedefsiz olur.");
  expect(await texts("2026-12-25", true)).toEqual(["25 Aralık’tan itibaren hedef olmaz; o güne kadar bir şey değişmez."]);
});

test("geçmiş satırları hangi günlerde geçerli olduğunu yazar", async () => {
  for (const [day, amount] of [["2000-01-01", 1500], ["2026-12-05", 2000], ["2026-12-10", null], ["2026-12-11", 2300], ["2026-12-24", 2500]] as const) await set(day, amount);
  const history = await past();
  expect(history.history.map((_, index) => periodText(index, history))).toEqual([
    "24 Aralık’tan itibaren, henüz başlamadı",
    "11 Aralık’tan beri",
    "yalnızca 10 Aralık’ta",
    "5 Aralık’tan 9 Aralık’a kadar",
    "4 Aralık’a kadar",
  ]);
});
