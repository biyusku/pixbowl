/** "2026-12-19" → "19 Aralık Cumartesi". Gün bir takvim tarihidir, saat dilimi yoktur; UTC ile yazılır ki kaymasın. */
export function formatDay(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  const format = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year });
  return format.format(new Date(`${day}T00:00:00Z`));
}

/** "15 Aralık"; yılı bugünkünden farklıysa "15 Aralık 2025". Haftanın günü yazmaz. */
export function shortDay(day: string, today: string): string {
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric";
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long", year }).format(new Date(`${day}T00:00:00Z`));
}

/** Pazartesiden pazara, kısa ve uzun adlarıyla. */
export const WEEK_DAYS = [
  { short: "Pt", name: "Pazartesi" },
  { short: "Sa", name: "Salı" },
  { short: "Ça", name: "Çarşamba" },
  { short: "Pe", name: "Perşembe" },
  { short: "Cu", name: "Cuma" },
  { short: "Ct", name: "Cumartesi" },
  { short: "Pz", name: "Pazar" },
] as const;

/** Pazartesisi verilen hafta: "14–20 Aralık", ay değişiyorsa "30 Kasım – 6 Aralık". */
export function weekText(monday: string, today: string): string {
  const sunday = addDays(monday, 6);
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  return sameMonth ? `${Number(monday.slice(8))}–${shortDay(sunday, today)}` : `${shortDay(monday, today)} – ${shortDay(sunday, today)}`;
}

/** Takvimde var olan bir gün mü: "2026-02-30" değildir. */
export function isDay(text: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && addDays(text, 0) === text;
}

// Ayların ekleri okunuşlarından gelir: "Ocak’tan", "Nisan’dan", "Eylül’den".
const MONTH_FROM = ["tan", "tan", "tan", "dan", "tan", "dan", "dan", "tan", "den", "den", "dan", "tan"];
const MONTH_TO = ["a", "a", "a", "a", "a", "a", "a", "a", "e", "e", "a", "a"];

/**
 * Cümlenin içinde ekiyle gün: from "15 Aralık’tan", at "15 Aralık’ta", to "15 Aralık’a". Yıl yazılınca ek yıla
 * düşer ve okunuşa göre değişir; onun yerine "15 Aralık 2025 gününden" denir.
 */
export function dayInSentence(day: string, today: string, role: "from" | "at" | "to"): string {
  const date = shortDay(day, today);
  if (day.slice(0, 4) !== today.slice(0, 4)) return `${date} ${{ from: "gününden", at: "gününde", to: "gününe" }[role]}`;
  const month = Number(day.slice(5, 7)) - 1;
  return `${date}’${role === "to" ? MONTH_TO[month] : role === "from" ? MONTH_FROM[month] : MONTH_FROM[month]!.slice(0, 2)}`;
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

/** Kaydın yendiği takvim tarihi, profilin saat diliminde: "2026-12-19". Kaydın günü değil; gün sınırını sunucu uygular. */
export const formatDate = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));

/** O anda saat diliminin UTC'den farkı: "+03:00". */
function offsetAt(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(instant);
  const name = parts.find(({ type }) => type === "timeZoneName")?.value ?? "GMT";
  return name === "GMT" ? "+00:00" : name.slice(3);
}

const offsetMinutes = (offset: string) => (offset.startsWith("-") ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4)));

/**
 * Formda yazılan tarih ve saati sunucunun beklediği yazıma çevirir: "2026-12-19", "13:30" → "2026-12-19T13:30:00+03:00".
 * Hesap değil yazım: farkı saat dilimi verir, kaydın hangi güne düştüğünü yine sunucu bulur. Yaz saatine geçişte
 * iki fark olabilir; saatin o anda geçerli olanı seçilir.
 */
export function zonedTime(date: string, time: string, timeZone: string): string {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const guess = offsetAt(wall, timeZone);
  const offset = offsetAt(wall - offsetMinutes(guess) * 60_000, timeZone);
  return `${date}T${time}:00${offset}`;
}

// Yuvarlama sunucunundur. Buradaki basamak sınırı yalnızca varsayılan üç basamağın ikinci bir yuvarlama yapmasını önler.
const numbers = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 });

export const formatNumber = (value: number) => numbers.format(value);
export const formatAmount = (value: number, unit: string) => `${numbers.format(value)} ${unit}`;
export const formatPercent = (value: number) => `%${numbers.format(value)}`;

/**
 * Mililitre litre olarak, en çok iki basamak küsuratla: 1250 → "1,25". Aşağı yuvarlanır ki 1.995 ml, "2 litre hedefin
 * %99’u"nun üstünde "2 litre" diye yazmasın; içilmiş su da hiçbir zaman 0 yazmaz.
 */
export const formatLitres = (ml: number) => numbers.format(ml > 0 ? Math.max(1, Math.floor(ml / 10)) / 100 : 0);

// Sayının okunuşundaki son sözcüğe göre iyelik eki: "bir"den "dokuz"a, "on"dan "doksan"a.
const UNIT_ENDINGS = ["", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
const TEN_ENDINGS = ["", "u", "si", "u", "ı", "si", "ı", "i", "i", "ı"];

/** "%83’ü", "%42’si": cümlenin içinde geçen yüzde. Ek yazının değil okunuşun ekidir ("seksen üçü"). */
export function percentOf(value: number): string {
  // Ondalıklı sayı virgülden sonrasıyla biter: 12,5 "on iki virgül beşi".
  const digits = Number(String(Math.abs(value)).split(".").at(-1));
  let ending = "ı"; // sıfır
  if (digits % 10) ending = UNIT_ENDINGS[digits % 10]!;
  else if (digits % 100) ending = TEN_ENDINGS[(digits % 100) / 10]!;
  else if (digits % 1000) ending = "ü"; // yüz
  else if (digits) ending = "i"; // bin
  return `${formatPercent(value)}’${ending}`;
}
