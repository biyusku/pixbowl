export const PERIODS = ["day", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];

/** Günü içeren dönemin ilk ve son günü. Hafta pazartesi başlar, ay takvim ayıdır. */
export function periodRange(period: Period, date: string): { date_from: string; date_to: string } {
  // Takvim günüyle hesap; saat dilimi karışmasın diye hep UTC.
  const at = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
  if (period === "day") return { date_from: date, date_to: date };
  if (period === "month") return { date_from: at(year, month - 1, 1), date_to: at(year, month, 0) };
  const daysSinceMonday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = day - daysSinceMonday;
  return { date_from: at(year, month - 1, monday), date_to: at(year, month - 1, monday + 6) };
}

const DAY_MS = 86_400_000;
/** Aralıktaki her gün, iki uç da dahil. */
export function daysInRange(date_from: string, date_to: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${date_from}T00:00:00Z`); at <= Date.parse(`${date_to}T00:00:00Z`); at += DAY_MS) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days;
}
