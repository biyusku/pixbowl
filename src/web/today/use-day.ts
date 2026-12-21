import { useCallback } from "react";
import { type Entry, getDaySummary, getMeta, listDay, type Meta, type Summary } from "../api.ts";
import { useLoaded } from "../use-loaded.ts";

export type Day = { date: string; meta: Meta; summary: Summary; entries: Entry[] };

/** Yazan uçların ortak yanıtı: kayıtların son hali ve etkilenen günlerin özetleri. */
export type Written = { entries: Entry[]; day_summaries: Summary[] };

/** Yazılanı eldeki güne işler; ikinci bir okuma gerekmez. Silinen ya da başka güne taşınan kayıt listeden düşer. */
function applyTo(day: Day, { entries, day_summaries }: Written): Day {
  const changed = new Set(entries.map(({ id }) => id));
  const here = entries.filter((entry) => entry.day === day.date && entry.deleted_at === null);
  return {
    ...day,
    summary: day_summaries.find(({ date_from }) => date_from === day.date) ?? day.summary,
    entries: [...day.entries.filter(({ id }) => !changed.has(id)), ...here].sort(inEatingOrder),
  };
}

/** Sunucunun listesiyle aynı sıra: yenme anı, anı bilinmeyen sonda, sonra giriş sırası. */
function inEatingOrder(a: Entry, b: Entry): number {
  const instant = ({ eaten_at }: Entry) => (eaten_at === null ? Number.POSITIVE_INFINITY : Date.parse(eaten_at));
  const [first, second] = [instant(a), instant(b)];
  return first === second ? a.id - b.id : first - second;
}

async function loadDay(wanted: string | null): Promise<Day> {
  const metaRequest = getMeta();
  // Adreste gün yoksa hangi gün olduğunu sunucu söyler, tarayıcının saati değil.
  const date = wanted ?? (await metaRequest).today;
  const [meta, summary, { entries }] = await Promise.all([metaRequest, getDaySummary(date), listDay(date)]);
  return { date, meta, summary, entries };
}

/** Bir günün verisi. `wanted` null ise bugün. */
export function useDay(wanted: string | null) {
  const { data: day, apply, ...rest } = useLoaded(useCallback(() => loadDay(wanted), [wanted]));
  return { ...rest, day, apply: (written: Written) => apply((current) => applyTo(current, written)) };
}
