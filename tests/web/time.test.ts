import { expect, test } from "vitest";
import { formatDate, formatTime, zonedTime } from "../../src/web/format.ts";

test.each([
  ["2026-12-19", "13:30", "Europe/Istanbul", "2026-12-19T13:30:00+03:00"],
  ["2026-12-19", "00:15", "UTC", "2026-12-19T00:15:00+00:00"],
  ["2026-07-01", "08:00", "Europe/Berlin", "2026-07-01T08:00:00+02:00"],
  ["2026-12-19", "08:00", "Europe/Berlin", "2026-12-19T08:00:00+01:00"],
  ["2026-12-19", "21:45", "America/New_York", "2026-12-19T21:45:00-05:00"],
  ["2026-12-19", "09:00", "Asia/Kolkata", "2026-12-19T09:00:00+05:30"],
])("%s %s, %s → %s", (date, time, timeZone, expected) => {
  const zoned = zonedTime(date, time, timeZone);
  expect(zoned).toBe(expected);
  // Yazılan, aynı dilimde okununca formdaki tarih ve saate döner.
  expect(formatDate(zoned, timeZone)).toBe(date);
  expect(formatTime(zoned, timeZone)).toBe(time);
});

test("yaz saatine geçişin iki yanında o anın farkı seçilir", () => {
  // Berlin 29 Mart 2026'da 02:00'de 03:00'e geçer.
  expect(zonedTime("2026-03-29", "01:30", "Europe/Berlin")).toBe("2026-03-29T01:30:00+01:00");
  expect(zonedTime("2026-03-29", "04:00", "Europe/Berlin")).toBe("2026-03-29T04:00:00+02:00");
});
