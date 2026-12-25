export type DaySettings = {
  /** IANA saat dilimi, örnek: Europe/Istanbul */
  time_zone: string;
  /** Günün başladığı yerel saat, "SS:DD". Bundan önceki saatler önceki güne aittir. */
  day_start: string;
};

/**
 * Bir anın hangi güne ait olduğunu "YYYY-AA-GG" olarak verir.
 *
 * Saati dışarıdan alır; hem "bugün" hem de kayıtların hangi güne yazılacağı buradan çıkar.
 * Sınır yerel duvar saatiyle karşılaştırılır. "Şu andan 4 saat çıkar" yöntemi, yaz saatine
 * geçilen gecelerde yanlış günü verirdi.
 */
export function dayOf(instant: Date, { time_zone, day_start }: DaySettings): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(day_start);
  if (!match) throw new Error(`Gün sınırı "SS:DD" biçiminde olmalı, gelen: ${day_start}`);
  const boundary = Number(match[1]) * 60 + Number(match[2]);

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: time_zone,
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  const beforeBoundary = read("hour") * 60 + read("minute") < boundary;
  const day = new Date(Date.UTC(read("year"), read("month") - 1, read("day") - (beforeBoundary ? 1 : 0)));
  return day.toISOString().slice(0, 10);
}

/** Bir anın yerel takvim tarihi; gün başlangıcına bakmaz. */
export const calendarDay = (instant: Date, time_zone: string): string => dayOf(instant, { time_zone, day_start: "00:00" });

/** Bir anın yerel duvar saati: "14:20". */
export const clockTime = (instant: Date, time_zone: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: time_zone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(instant);
