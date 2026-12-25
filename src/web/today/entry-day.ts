import type { Entry, Meta } from "../api.ts";
import { addDays } from "../format.ts";

type Written = { /** Yendiği takvim günü. */ date: string; /** "03:30"; bilinmiyorsa boş. */ time: string };

/** Gece, gün başlamadan önce yenen: takvim günü yenidir ama kural onu önceki güne yazar. */
const isBeforeDayStart = ({ date, time }: Written, { day_start }: Meta) => date !== "" && time !== "" && time < day_start;
const ruleDay = (written: Written, meta: Meta) => (isBeforeDayStart(written, meta) ? addDays(written.date, -1) : written.date);

/**
 * Düzeltme penceresinin gün sorusu. Yalnızca iki gün de akla yatkınken sorulur: saat gün başlangıcından önceyse.
 * Seçili gelen, kullanıcı dokunmazsa sunucunun yazacağı gündür: kuralın günü ya da daha önce elle seçilmiş olan.
 *
 * @returns Sorulmayacaksa `undefined`. `selected`, kayıt bu iki günün dışındaysa yoktur.
 */
export function dayQuestion(entry: Pick<Entry, "day">, initial: Written, written: Written, meta: Meta): { days: [string, string]; selected: string | undefined } | undefined {
  if (!isBeforeDayStart(written, meta)) return undefined;
  const days: [string, string] = [addDays(written.date, -1), written.date];
  const isChosen = initial.time !== "" && entry.day !== ruleDay(initial, meta) && written.date === initial.date;
  const selected = isChosen ? entry.day : days[0];
  return { days, selected: days.includes(selected) ? selected : undefined };
}
