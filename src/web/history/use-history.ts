import { useCallback, useRef, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { ApiError, type Change, getChanges, getMeta, type Meta } from "../api.ts";
import { useLoaded } from "../use-loaded.ts";

export type Changes = {
  meta: Meta;
  today: string;
  /** En yenisi başta, arada boşluk olmadan. */
  changes: Change[];
  /** Daha eskisi varsa onun imleci. */
  next: number | null;
};

const PAGE_SIZE = 50;
/** Sunucunun bir yanıtta verdiği en çok satır. */
const MOST = 200;

/**
 * Baştan `oldest` numaralı satıra kadar (o da dahil) okur; verilmezse ilk sayfayı. Eldeki satırlara yeni gelenler
 * eklenmez, açılmış bölümün tamamı yeniden okunur: arada kaç satır yazılmış olursa olsun boşluk ve yineleme
 * olmaz, saat dilimi ya da gün başlangıcı değiştiyse eski satırların günü de doğru kalır.
 */
async function loadThrough(oldest: number | undefined, known: number): Promise<Changes> {
  // Biraz pay: birkaç yeni satır ikinci bir istek gerektirmesin.
  const size = oldest === undefined ? PAGE_SIZE : Math.min(MOST, known + 10);
  const [meta, first] = await Promise.all([getMeta(), getChanges(size)]);
  let page = first;
  const changes = [...page.changes];
  while (oldest !== undefined && page.next_before_id !== null && page.next_before_id > oldest) {
    page = await getChanges(size, page.next_before_id);
    changes.push(...page.changes);
  }
  const wanted = oldest === undefined ? changes : changes.filter(({ id }) => id >= oldest);
  const next = wanted.length < changes.length ? (oldest ?? null) : page.next_before_id;
  return { meta, today: first.today, changes: wanted, next };
}

/**
 * Geçmişin açılmış bölümü ve bir sayfa daha açmanın yolu.
 *
 * @param onArrive Yanıt geldi, ekrana henüz işlenmedi: sayfa nerede durduğunu burada ölçer.
 */
export function useHistory(onArrive: () => void) {
  const shown = useRef<{ oldest: number | undefined; count: number }>({ oldest: undefined, count: 0 });
  const load = useCallback(async () => {
    try {
      const loaded = await loadThrough(shown.current.oldest, shown.current.count);
      // Bu okuma sürerken daha eskiler açıldıysa sonucu kullanılmaz (use-loaded yeniden okur), sınır da geri gitmez.
      const oldest = loaded.changes.at(-1)?.id;
      if (shown.current.oldest === undefined || (oldest ?? Infinity) <= shown.current.oldest) {
        shown.current = { oldest, count: loaded.changes.length };
      }
      return loaded;
    } finally {
      onArrive();
    }
  }, [onArrive]);
  const { data, error, reload, apply } = useLoaded(load);

  const [older, setOlder] = useState<{ busy: boolean; error?: ApiError }>({ busy: false });
  /** Bir sayfa daha. Okunamazsa eldeki liste kalır. `onEnd`: liste bitti; ekrana işlenmeden önce, eklenen ilk satırla çağrılır. */
  async function showOlder(onEnd: (first: number | undefined) => void) {
    const before = data?.next;
    if (before == null || older.busy) return;
    setOlder({ busy: true });
    try {
      const page = await getChanges(PAGE_SIZE, before);
      const oldest = page.changes.at(-1)?.id;
      if (oldest !== undefined) shown.current = { oldest, count: shown.current.count + page.changes.length };
      onArrive();
      if (page.next_before_id === null) onEnd(page.changes[0]?.id);
      apply((current) =>
        current.next === before
          ? { ...current, changes: [...current.changes, ...page.changes], next: page.next_before_id }
          : current,
      );
      setOlder({ busy: false });
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) location.replace(PAGE.signIn);
      setOlder({ busy: false, error: failure });
    }
  }
  return { data, error, reload, older, showOlder };
}
