import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Entry, getDaySummary, getMeta, listDay, type Meta, type Summary } from "../api.ts";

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

/**
 * Bir günün verisi. `wanted` null ise bugün. Sayfa öne gelince tazelenir: kullanıcı kaydı Claude'a
 * yazdırmış ya da gün değişmiş olabilir.
 */
export function useDay(wanted: string | null) {
  const [day, setDay] = useState<Day>();
  const [error, setError] = useState<ApiError>();
  const latest = useRef(0);
  const loading = useRef(false);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    loading.current = true;
    try {
      const loaded = await loadDay(wanted);
      if (request !== latest.current) return;
      setDay(loaded);
      setError(undefined);
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (request !== latest.current) return;
      if (failure.status === 401) location.replace("/giris");
      // Eldeki gün silinmez; tazelenemediği ayrıca söylenir.
      else setError(failure);
    } finally {
      if (request === latest.current) loading.current = false;
    }
  }, [wanted]);

  const apply = useCallback(
    (written: Written) => {
      setDay((current) => current && applyTo(current, written));
      // Yazmadan önce başlamış bir okuma eski veriyi getirir; onun yerine yeniden okunur.
      if (loading.current) void reload();
    },
    [reload],
  );

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void reload();
    };
    // Geri tuşuyla önbellekten dönen sayfa; ilk açılışta da gelir, o zaman veri zaten yükleniyordur.
    const returned = (event: PageTransitionEvent) => event.persisted && refresh();
    void reload();
    document.addEventListener("visibilitychange", refresh);
    addEventListener("focus", refresh);
    addEventListener("pageshow", returned);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", refresh);
      removeEventListener("focus", refresh);
      removeEventListener("pageshow", returned);
    };
  }, [reload]);

  return { day, error, reload, apply };
}
