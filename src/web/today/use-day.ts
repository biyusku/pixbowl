import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Entry, getDaySummary, getMeta, listDay, type Meta, type Summary } from "../api.ts";

export type Day = { date: string; meta: Meta; summary: Summary; entries: Entry[] };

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

  const reload = useCallback(async () => {
    const request = ++latest.current;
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
    }
  }, [wanted]);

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

  return { day, error, reload };
}
