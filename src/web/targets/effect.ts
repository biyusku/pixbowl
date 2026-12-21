import type { TargetHistory } from "../api.ts";
import { addDays, dayInSentence, formatAmount, shortDay } from "../format.ts";
import { targetTypeText } from "../labels.ts";

/** Sunucunun kabul ettiği ilk gün (services/input.ts); tohum hedefler o gün başlar. */
const FIRST_DAY = "2000-01-01";

/*
 * Hedefi yazmadan önce neyin değişeceği. Hesap yoktur: seçilen gün, besinin öteki hedef satırlarının günleriyle
 * karşılaştırılır. Kural sunucunundur (targetsOn): bir hedef, besinin sonraki hedef satırına kadar geçerlidir.
 */

type Row = TargetHistory["history"][number];

export type Effect = {
  /** Özeti değişecek günler, bugün dahil ve iki uç dahil. Hedef ileride başlıyorsa yok. */
  changed: { from: string; to: string } | null;
  /** Aynı günde duran ve üstüne yazılacak satır. */
  replaces: Row | undefined;
  /** Yazılandan sonra gelen ilk satır; ondan sonrası değişmez. */
  next: Row | undefined;
};

/** Gün "2026-12-19" biçiminde metindir; metin sırası takvim sırasıdır. */
export function effectOf(day: string, { today, history }: TargetHistory): Effect {
  const replaces = history.find(({ valid_from }) => valid_from === day);
  // Geçmiş en yeniden eskiyedir: sonraki satır, günden sonrakilerin en eskisi.
  const next = history.filter(({ valid_from }) => valid_from > day).at(-1);
  const lastDay = next && next.valid_from <= today ? addDays(next.valid_from, -1) : today;
  return { changed: day > today ? null : { from: day, to: lastDay }, replaces, next };
}

/** "en çok 2.300 mg"; kaldırılmış hedefte "hedefsiz". */
export const rowText = ({ amount, type }: Pick<Row, "amount" | "type">, unit: string) =>
  amount === null ? "hedefsiz" : `${targetTypeText(type)} ${formatAmount(amount, unit)}`;

export type EffectText = { text: string; /** Geçmiş günlerin özeti değişiyor ya da var olan bir satır siliniyor: gözden kaçmamalı. */ warn: boolean };

/** Kaydetmeden önce söylenecekler; `removes`: hedef konmuyor, kaldırılıyor. Bugün başlayan ve kimsenin yerine geçmeyen hedefte söylenecek bir şey yoktur. */
export function effectTexts(day: string, history: TargetHistory, unit: string, removes = false): EffectText[] {
  if (day === "") return [];
  const { today } = history;
  const { changed, replaces, next } = effectOf(day, history);
  const at = (date: string, role: "from" | "at" | "to") => dayInSentence(date, today, role);
  const texts: EffectText[] = [];

  if (!changed) {
    const start = removes ? `${at(day, "from")} itibaren hedef olmaz` : `Bu hedef ${at(day, "at")} başlar`;
    texts.push({ text: `${start}; o güne kadar bir şey değişmez.`, warn: false });
  } else if (day < today) {
    const all = changed.to === today;
    const days = all
      ? `${at(changed.from, "from")} bugüne kadarki günler`
      : changed.to === changed.from
        ? `Yalnızca ${shortDay(day, today)} günü`
        : `Yalnızca ${at(changed.from, "from")} ${at(changed.to, "to")} kadar (o gün dahil) günler`;
    const also = all ? " de" : "";
    // "günler" → "günlerin", "günü" → "gününün".
    const owner = days.endsWith("günü") ? `${days}nün` : `${days}in`;
    texts.push({ text: removes ? `${days}${also} hedefsiz olur.` : `${owner} özeti${also} bu hedefe göre değişir.`, warn: true });
  }
  if (replaces && !(removes && replaces.amount === null)) {
    const same = day === today ? "Bugün" : at(day, "at");
    const what = replaces.amount === null ? `Hedef ${same.toLocaleLowerCase("tr")} kaldırılmıştı; onun` : `${same} başlayan hedefin (${rowText(replaces, unit)})`;
    texts.push({ text: `${what} yerine geçer.`, warn: true });
  }
  if (next) {
    const started = next.valid_from <= today;
    texts.push({
      text:
        next.amount === null
          ? `${at(next.valid_from, "from")} sonrası hedefsiz kalır.`
          : `${at(next.valid_from, "at")} ${started ? "başlayan" : "başlayacak"} hedef (${rowText(next, unit)}) yerinde kalır.`,
      warn: false,
    });
  }
  return texts;
}

/** Hedef geçmişinde bir satırın geçerli olduğu günler: "14 Aralık’tan beri", "1 Aralık ile 13 Aralık arası". */
export function periodText(index: number, { today, history }: TargetHistory): string {
  const row = history[index]!;
  const newer = history[index - 1];
  const at = (date: string, role: "from" | "to") => dayInSentence(date, today, role);
  if (row.state === "upcoming") return `${at(row.valid_from, "from")} itibaren, henüz başlamadı`;
  // Tohum hedefler sunucunun kabul ettiği ilk günden başlar; o gün kullanıcıya bir şey söylemez.
  const isSeed = row.valid_from === FIRST_DAY;
  if (row.state === "current") return isSeed ? "başlangıçtan beri" : `${at(row.valid_from, "from")} beri`;
  const last = addDays(newer!.valid_from, -1);
  if (isSeed) return `${at(last, "to")} kadar`;
  return last === row.valid_from ? `yalnızca ${dayInSentence(last, today, "at")}` : `${at(row.valid_from, "from")} ${at(last, "to")} kadar`;
}
