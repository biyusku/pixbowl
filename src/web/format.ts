/** "2026-12-19" → "19 Aralık Cumartesi". Gün bir takvim tarihidir, saat dilimi yoktur; UTC ile yazılır ki kaymasın. */
export function formatDay(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  const format = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year });
  return format.format(new Date(`${day}T00:00:00Z`));
}

/** Takvimde `days` gün sonrası; yalnızca önceki ve sonraki güne gitmek için. "Bugün" buradan değil sunucudan gelir. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Kaydın yendiği saat, tarayıcının değil profilin saat diliminde. */
export const formatTime = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("tr-TR", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(instant));

// Yuvarlama sunucunundur. Buradaki basamak sınırı yalnızca varsayılan üç basamağın ikinci bir yuvarlama yapmasını önler.
const numbers = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 });

export const formatNumber = (value: number) => numbers.format(value);
export const formatAmount = (value: number, unit: string) => `${numbers.format(value)} ${unit}`;
export const formatPercent = (value: number) => `%${numbers.format(value)}`;
