import { useRef, useState } from "react";
import { ApiError } from "./api.ts";

/**
 * Bir formun gönderimi. Aynı içerik ikinci kez giderse (çift dokunma, kopan bağlantıdan sonra yeniden
 * deneme) ilk istekteki gövde ve kimlik yinelenir; sunucu onu tanır, ikinci kayıt açmaz. İçerik değişirse
 * yeni bir istektir.
 *
 * @param send Yazar ve sonucu işler. Hata verirse form açık kalır, hata `error`'dadır.
 */
export function useSubmit<Body>(send: (body: Body, key: string) => Promise<void>) {
  const [error, setError] = useState<ApiError>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const last = useRef<{ content: string; body: Body; key: string }>(undefined);

  /** `complete`, gövdeye gönderim anında bir kez eklenenler içindir (kaydın zamanı); yinelemede değişmez. */
  async function submit<Content>(content: Content, complete: (content: Content) => Body) {
    if (running.current) return;
    const text = JSON.stringify(content);
    if (last.current?.content !== text) {
      last.current = { content: text, body: complete(content), key: crypto.randomUUID() };
    }
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await send(last.current.body, last.current.key);
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { submit, busy, error };
}
