import { expect, test } from "vitest";
import { columnsOf } from "../../src/web/week/columns.ts";

// Haftanın gün sütunlarının yeri (docs/parca-4c.md, "Hafta sayfası"). Yüzdeler sunucudan gelir, burada yalnızca çizim.

const target = (type: "min" | "max" | "around", amount = 2000) => ({
  target: { amount, type, valid_from: "2026-12-01" },
  met_range: type === "around" ? { from: 90, to: 110 } : null,
});
const day = (target_percent: number | null, total: number | null = target_percent === null ? null : target_percent * 20) => ({ total, target_percent });
const heights = (columns: ReturnType<typeof columnsOf>) => columns.bars.map(({ height }) => height && Math.round(height));

test("olağan haftada ölçek sabittir: bant hep aynı yerdedir, %100 bandın ortasında", () => {
  const quiet = columnsOf([day(40), day(100)], target("around"));
  const full = columnsOf([day(95), day(117)], target("around"));
  expect(quiet.band).toEqual(full.band);
  expect(heights(quiet)).toEqual([34, 85]);
  expect(quiet.band!.from).toBeLessThan(85);
  expect(quiet.band!.to).toBeGreaterThan(86);
  expect(full.bars.map(({ overflow }) => overflow)).toEqual([false, false]);
});

test("hedefin beş katı yenen gün ötekileri okunmaz yapmaz: kendisi tepede ve sivri uçlu, ötekiler yarının üstünde", () => {
  const { bars, band } = columnsOf([day(500), day(100), day(50)], target("around"));
  expect(bars[0]).toEqual({ height: 100, overflow: true });
  expect(bars[1]).toEqual({ height: 62.5, overflow: false });
  expect(bars[2]!.height).toBeGreaterThan(30);
  expect(band!.to - band!.from).toBeGreaterThan(10);
});

test("aşım ölçeğe sığıyorsa sütun kendi boyundadır, ucu kesilmez", () => {
  const { bars } = columnsOf([day(140), day(70)], target("around"));
  expect(bars).toEqual([{ height: 100, overflow: false }, { height: 50, overflow: false }]);
});

test("verisi olmayan günün boyu yoktur, sıfır da değildir; sıfır yenen gün sıfırdır", () => {
  expect(columnsOf([day(null), day(0)], target("around")).bars).toEqual([{ height: null, overflow: false }, { height: 0, overflow: false }]);
});

test("en az ve en çok hedefte bant yerine hedefin çizgisi vardır", () => {
  for (const type of ["min", "max"] as const) {
    const { band, line } = columnsOf([day(80)], target(type));
    expect(band).toBeNull();
    expect(line).toBeCloseTo(85.5, 1);
  }
});

test("hedefsiz haftada sütunlar haftanın en çok yenen gününe göredir; bant ve çizgi yoktur", () => {
  const columns = columnsOf([day(null, 1000), day(null, 2500), day(null)], { target: null, met_range: null });
  expect(columns).toEqual({ bars: [{ height: 40, overflow: false }, { height: 100, overflow: false }, { height: null, overflow: false }], band: null, line: null });
  expect(columnsOf([day(null, 0)], { target: null, met_range: null }).bars[0]!.height).toBe(0);
});

test("haftanın hedefi varken hedefsiz geçen gün aynı ölçekte yerini bulur", () => {
  expect(heights(columnsOf([day(null, 2000), day(100)], target("around")))).toEqual([85, 85]);
});
