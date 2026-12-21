import { expect, test } from "vitest";
import { dayInSentence, formatDate, formatTime, isDay, weekText, zonedTime } from "../../src/web/format.ts";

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

test.each([
  ["2026-01-05", "5 Ocak’tan", "5 Ocak’ta", "5 Ocak’a"],
  ["2026-04-01", "1 Nisan’dan", "1 Nisan’da", "1 Nisan’a"],
  ["2026-08-30", "30 Ağustos’tan", "30 Ağustos’ta", "30 Ağustos’a"],
  ["2026-09-09", "9 Eylül’den", "9 Eylül’de", "9 Eylül’e"],
  ["2026-10-29", "29 Ekim’den", "29 Ekim’de", "29 Ekim’e"],
  ["2026-12-15", "15 Aralık’tan", "15 Aralık’ta", "15 Aralık’a"],
  ["2025-12-15", "15 Aralık 2025 gününden", "15 Aralık 2025 gününde", "15 Aralık 2025 gününe"],
])("cümlede gün: %s", (day, from, at, to) => {
  expect((["from", "at", "to"] as const).map((role) => dayInSentence(day, "2026-12-19", role))).toEqual([from, at, to]);
});

test.each([
  ["2026-12-14", "14–20 Aralık"],
  ["2026-11-30", "30 Kasım – 6 Aralık"],
  ["2025-12-01", "1–7 Aralık 2025"],
  ["2026-12-28", "28 Aralık – 3 Ocak 2027"],
])("haftanın adı: %s", (monday, text) => {
  expect(weekText(monday, "2026-12-19")).toBe(text);
});

test("takvimde olmayan gün tanınır", () => {
  expect(["2026-12-19", "2024-02-29"].every(isDay)).toBe(true);
  expect(["2026-02-30", "2026-02-29", "2026-13-01", "2026-1-1", "dün", ""].filter(isDay)).toEqual([]);
});
