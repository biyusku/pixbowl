/** "2026-12-19" → "19 Aralık Cumartesi". Gün bir takvim tarihidir, saat dilimi yoktur; UTC ile yazılır ki kaymasın. */
export function formatDay(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  const format = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year });
  return format.format(new Date(`${day}T00:00:00Z`));
}
