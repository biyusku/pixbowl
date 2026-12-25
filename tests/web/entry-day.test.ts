import { expect, test } from "vitest";
import type { Meta } from "../../src/web/api.ts";
import { dayQuestion } from "../../src/web/today/entry-day.ts";

const meta = { day_start: "04:00" } as Meta;
const at = (date: string, time: string) => ({ date, time });
const NIGHT = at("2026-12-20", "03:30");

test.each([
  ["gün başlangıcında", at("2026-12-20", "04:00"), meta],
  ["saat boşken", at("2026-12-20", ""), meta],
  ["gün boşken", at("", "03:30"), meta],
  ["gün gece yarısı başlıyorsa", at("2026-12-20", "00:00"), { day_start: "00:00" } as Meta],
])("%s sorulmaz", (_name, written, meta) => {
  expect(dayQuestion({ day: "2026-12-20" }, NIGHT, written, meta)).toBeUndefined();
});

test.each([
  ["kuralla yazılmış", "2026-12-19", NIGHT, NIGHT, "2026-12-19"],
  ["elle seçilmiş", "2026-12-20", NIGHT, NIGHT, "2026-12-20"],
  ["elle seçilmiş, saati düzelen", "2026-12-20", NIGHT, at("2026-12-20", "03:40"), "2026-12-20"],
  ["elle seçilmiş, başka güne taşınan", "2026-12-20", NIGHT, at("2026-12-21", "03:30"), "2026-12-20"],
  ["elle seçilmiş, önceki güne taşınan", "2026-12-20", NIGHT, at("2026-12-19", "03:30"), "2026-12-18"],
  ["gündüzden geceye alınan", "2026-12-20", at("2026-12-20", "13:00"), NIGHT, "2026-12-19"],
  ["saati yokken gece saati yazılan", "2026-12-20", at("2026-12-20", ""), NIGHT, "2026-12-19"],
  // Claude bir gün sonraya da yazabilir: iki seçenekten biri seçili gösterilseydi yanlış olurdu.
  ["ertesi güne yazılmış", "2026-12-21", NIGHT, NIGHT, undefined],
])("%s kayıtta seçili gelen", (_name, day, initial, written, selected) => {
  const [year = 0, month = 0, date = 0] = written.date.split("-").map(Number);
  const before = new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
  expect(dayQuestion({ day }, initial, written, meta)).toEqual({ days: [before, written.date], selected });
});
