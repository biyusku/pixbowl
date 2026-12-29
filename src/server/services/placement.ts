/** Yemeğin ve suyun ortak zaman kuralları: ne zaman, hangi güne. */
import * as z from "zod";
import { calendarDay, type DaySettings, dayOf } from "./day.ts";
import { positionPrefix, type Problem, problem, type Warning } from "./errors.ts";
import { FIRST_DAY, zonedTime } from "./input.ts";

export const moment = z.union(
  [...zonedTime, z.iso.date()],
  "saat dilimli ISO 8601 zamanı (2026-12-19T13:30:00+03:00) ya da yalnızca gün (2026-12-19) olmalı",
);

/** `at`, girildiği saat dilimi farkıyla an; yalnızca gün biliniyorsa boş. */
export type Placement = { day: string; at: string | null };
/** İstekte gelen zaman ve elle seçilen gün. */
export type SentTime = { at?: string; day?: string };
/** Zaman alanının girdideki adı ve iletilerdeki fiili. */
export type TimeField = { field: string; done: string };

export const hasTime = (at: string) => at.includes("T");

/** Saat verilmediyse kayıt doğrudan o güne aittir; gün sınırı yalnızca saati bilinen kayda uygulanır. Elle seçilen gün geçer. */
export function placeInTime(at: string, settings: DaySettings, chosen?: string): Placement {
  if (!hasTime(at)) return { day: chosen ?? at, at: null };
  return { day: chosen ?? dayOf(new Date(at), settings), at };
}

const DAY_MS = 86_400_000;
const addMonths = (day: string, months: number) => {
  const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + months, date)).toISOString().slice(0, 10);
};

type Rules = TimeField & { settings: DaySettings; today: string; position: number | null };

/**
 * Yılı yanlış yazılmış kayıt ("2206") bir daha hiçbir özette görünmez, o yüzden reddedilir. Bir yıla kadar
 * ilerisi ve altı aydan eskisi mümkündür ama olağan değildir; onlar `dayWarnings` ile uyarı döndürür.
 * Elle seçilen gün ayrıca kaydın kendi zamanına bakar: iki gün ötesi yazım yanlışıdır.
 */
export function dayProblems(placed: Placement, sent: SentTime, { field, done, settings, today, position }: Rules): Problem[] {
  const problems: Problem[] = [];
  const [wrong, received] = sent.day === undefined ? ([field, sent.at] as const) : (["day", sent.day] as const);
  const reject = (expected: string) => problems.push(problem({ position, field: wrong, received, expected }));
  const last = addMonths(today, 12);
  if (placed.day < FIRST_DAY || placed.day > last) reject(`${FIRST_DAY} ile ${last} arasında bir gün olmalı`);
  if (sent.day === undefined) return problems;
  if (placed.at !== null) {
    const actual = calendarDay(new Date(placed.at), settings.time_zone);
    if (Math.abs(Date.parse(sent.day) - Date.parse(actual)) > DAY_MS) reject(`${done} takvim gününden (${actual}) en çok bir gün uzak olmalı`);
  } else if (sent.at !== undefined && sent.at !== sent.day) {
    reject(`${field} ile aynı gün olmalı (${sent.at}): saatsiz kayıtta tek gün vardır`);
  }
  return problems;
}

/** Mümkün ama sıra dışı gün. Kayıt yine de yazılır. */
export function dayWarnings({ day, at }: Placement, { field, today, position }: Pick<Rules, "field" | "today" | "position">): Warning[] {
  const warn = (code: "future_day" | "old_day", what: string): Warning[] => [
    { code, position, field, received: at ?? day, message: `${positionPrefix(position)}kayıt ${what} bir güne yazıldı: ${day}, bugün: ${today}` },
  ];
  if (day > today) return warn("future_day", "ileri");
  return day < addMonths(today, -6) ? warn("old_day", "altı aydan eski") : [];
}

type Timed = { id: number; at: string | null };
const instantOf = ({ at }: Timed) => (at === null ? Number.POSITIVE_INFINITY : Date.parse(at));
/**
 * Gün içindeki sıra: saati bilinmeyen sonda, eşitse giriş sırası. Zamanlar metin olarak değil an olarak karşılaştırılır, saat
 * dilimi farkları değişebilir. Sıralama burada yapılır: Postgres 16 saatten büyük bir farkı ("+18:00") çevirirken hata verir
 * ve bütün liste düşerdi.
 */
export function inTimeOrder(a: Timed, b: Timed): number {
  const [first, second] = [instantOf(a), instantOf(b)];
  return first === second ? a.id - b.id : first - second;
}
