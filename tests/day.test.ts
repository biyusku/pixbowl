import { describe, expect, test } from "vitest";
import { dayOf } from "../src/server/services/day.ts";

const istanbul = { time_zone: "Europe/Istanbul", day_start: "04:00" };
// İstanbul yıl boyunca UTC+3.
const at = (local: string) => new Date(`${local}+03:00`);

describe("dayOf", () => {
  test.each([
    ["2026-12-19T03:30:00", "2026-12-18"],
    ["2026-12-19T03:59:59", "2026-12-18"],
    ["2026-12-19T04:00:00", "2026-12-19"],
    ["2026-12-19T04:30:00", "2026-12-19"],
    ["2026-12-19T23:59:00", "2026-12-19"],
    ["2026-12-20T00:10:00", "2026-12-19"],
  ])("İstanbul %s → %s", (local, day) => {
    expect(dayOf(at(local), istanbul)).toBe(day);
  });

  test("ay ve yıl başında da önceki günü bulur", () => {
    expect(dayOf(at("2027-01-01T02:00:00"), istanbul)).toBe("2026-12-31");
    expect(dayOf(at("2028-03-01T02:00:00"), istanbul)).toBe("2028-02-29");
  });

  test("gün sınırı değişince sonuç da değişir", () => {
    const instant = at("2026-12-19T03:30:00");
    expect(dayOf(instant, { ...istanbul, day_start: "03:00" })).toBe("2026-12-19");
    expect(dayOf(instant, { ...istanbul, day_start: "03:31" })).toBe("2026-12-18");
    expect(dayOf(at("2026-12-19T00:00:00"), { ...istanbul, day_start: "00:00" })).toBe("2026-12-19");
  });

  test("saat dilimi değişince sonuç da değişir", () => {
    expect(dayOf(at("2026-12-19T04:30:00"), { ...istanbul, time_zone: "America/New_York" })).toBe("2026-12-18");
  });

  test("yaz saatine geçilen gecede duvar saatine bakar", () => {
    // Berlin 2026-03-29'da 02:00'den 03:00'e atlar; 04:30 yereli 02:30 UTC'dir.
    const berlin = { time_zone: "Europe/Berlin", day_start: "04:00" };
    expect(dayOf(new Date("2026-03-29T02:30:00Z"), berlin)).toBe("2026-03-29");
    expect(dayOf(new Date("2026-03-29T01:30:00Z"), berlin)).toBe("2026-03-28");
  });

  test.each(["4:00", "24:00", "04:60", ""])("geçersiz gün sınırını reddeder: %j", (day_start) => {
    expect(() => dayOf(new Date(), { ...istanbul, day_start })).toThrow("Gün sınırı");
  });
});
