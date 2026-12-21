import { describe, expect, test } from "vitest";
import { BAR_SCALE, barGeometry } from "../../src/web/bar.ts";
import { metRangeOf } from "../../src/server/services/status.ts";

const around = metRangeOf({ type: "around" });

describe("çubuğun geometrisi", () => {
  test("around hedefte tamam aralığı her gün aynı yerdedir: ölçek hedefin %120'si", () => {
    expect(BAR_SCALE.around).toBe(120);
    const { band, fill, overflow } = barGeometry(83, "around", around);
    expect(band?.from).toBeCloseTo(75);
    expect(band?.to).toBeCloseTo(91.667, 2);
    expect(fill).toBeCloseTo(69.167, 2);
    expect(overflow).toBe(false);
  });

  test.each([
    [49, false],
    [100, false],
    [110, false],
    [120, false],
    [121, true],
    [514, true],
  ])("around %%%s: dolgu çubuğu geçmez, ölçeği aşınca ucu sivrilir (%s)", (percent, overflow) => {
    const geometry = barGeometry(percent, "around", around);
    expect(geometry.fill).toBeLessThanOrEqual(100);
    expect(geometry.overflow).toBe(overflow);
  });

  test("hedefin beş katı: çubuk tam dolu, taşmaz", () => {
    expect(barGeometry(500, "around", around)).toMatchObject({ fill: 100, overflow: true });
    expect(barGeometry(500, "max", null)).toMatchObject({ fill: 100, overflow: true });
  });

  test("aralığı aşılan around hedefte hedefin yeri çizgiyle kalır; aralıkta ve altında çizgi yoktur", () => {
    expect(barGeometry(111, "around", around).limit).toBeCloseTo(83.333, 2);
    expect(barGeometry(500, "around", around).limit).toBeCloseTo(83.333, 2);
    expect(barGeometry(110, "around", around).limit).toBeNull();
    expect(barGeometry(50, "around", around).limit).toBeNull();
  });

  test("max hedefte sınır çizgisi hedefin yerindedir; min hedefte dolmak yeter, üstü taşma sayılmaz", () => {
    expect(barGeometry(50, "max", null).limit).toBeCloseTo(83.333, 2);
    expect(barGeometry(50, "max", null).band).toBeNull();
    expect(barGeometry(514, "min", null)).toEqual({ fill: 100, overflow: false, band: null, limit: null });
    expect(barGeometry(49, "min", null).fill).toBe(49);
  });

  test("tamam aralığı sunucudan gelir, sitede yazılı değildir", () => {
    expect(barGeometry(100, "around", { from: 80, to: 96 }).band).toEqual({ from: (80 / 120) * 100, to: 80 });
  });
});
