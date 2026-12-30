import { useCallback, useEffect, useRef, useState } from "react";
import { PAGE } from "../server/http/pages.ts";
import { ApiError } from "./api.ts";

/**
 * Sayfanın verisi. `load` değişince (başka gün, başka hafta) yeniden okunur; sonradan gelen eski yanıt
 * ekrandakinin üstüne yazılmaz. Sayfa öne gelince tazelenir: kullanıcı kaydı asistanına yazdırmış, hedefi
 * başka sekmede değiştirmiş ya da gün dönmüş olabilir. Bağlantı kopunca ve dönünce de okunur: ilki başarısız
 * olur ve görünen verinin eski olabileceği söylenir, ikincisi kendiliğinden tazeler.
 *
 * @param load Değişmediği sürece aynı fonksiyon olmalı (`useCallback` ya da bileşenin dışında).
 */
export function useLoaded<Data>(load: () => Promise<Data>) {
  // Neyin okunduğu yanında durur: başka haftanın verisi ya da hatası bu haftanınmış gibi görünmesin.
  const [loaded, setLoaded] = useState<{ load: () => Promise<Data>; data: Data }>();
  const [failed, setFailed] = useState<{ load: () => Promise<Data>; error: ApiError }>();
  const latest = useRef(0);
  const loading = useRef(false);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    loading.current = true;
    try {
      const data = await load();
      if (request !== latest.current) return;
      setLoaded({ load, data });
      setFailed(undefined);
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (request !== latest.current) return;
      if (failure.status === 401) location.replace(PAGE.signIn);
      // Eldeki veri silinmez; tazelenemediği ayrıca söylenir.
      else setFailed({ load, error: failure });
    } finally {
      if (request === latest.current) loading.current = false;
    }
  }, [load]);

  /** Yazmanın yanıtını eldeki veriye işler; ikinci bir okuma gerekmez. */
  const apply = useCallback(
    (change: (current: Data) => Data) => {
      setLoaded((current) => current && { ...current, data: change(current.data) });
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
    addEventListener("offline", refresh);
    addEventListener("online", refresh);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", refresh);
      removeEventListener("focus", refresh);
      removeEventListener("pageshow", returned);
      removeEventListener("offline", refresh);
      removeEventListener("online", refresh);
    };
  }, [reload]);

  return {
    data: loaded?.load === load ? loaded.data : undefined,
    /** En son gelen veri; yenisi beklenirken önceki gün ya da haftanınki olabilir. */
    last: loaded?.data,
    error: failed?.load === load ? failed.error : undefined,
    reload,
    apply,
  };
}
