import { useLayoutEffect, useRef, useState } from "react";
import { addWater, ApiError, type NewDrink, type WaterResult } from "../api.ts";

type Tap = { key: string; drink: NewDrink };

/** İstek sunucuya varmamış, geri çevrilmiş ya da yanıtı yolda kaybolmuş olabilir: aynısı yeniden gönderilir. */
const canRetry = ({ status }: ApiError) => status === 0 || status === 401 || status === 429 || status >= 500;

/** Yanıt bundan geç gelirse kart beklediğini söyler; çabuk gelirse yazı bir an görünüp kaybolmaz. */
const SLOW_MS = 300;

/**
 * Karttaki düğme. Her dokunuş kendi isteğidir: kimliği ve zamanı dokunulduğu anda belli olur, istekler sırayla gider.
 * Hızlı basınca hiçbiri kaybolmaz; bağlantı koparsa kalanlar bekler ve aynı kimlikle yeniden gönderildiği için ikilenmez.
 */
export function useQuickWater(onAdded: (result: WaterResult) => void) {
  const queue = useRef<Tap[]>([]);
  const running = useRef(false);
  const [waiting, setWaiting] = useState<NewDrink[]>([]);
  const [slow, setSlow] = useState(false);
  const [failure, setFailure] = useState<{ error: ApiError; drinks: NewDrink[]; again: boolean }>();
  // Sıra uzun sürerken sayfa yenilenmiş, gün dönmüş olabilir.
  const added = useRef(onAdded);
  useLayoutEffect(() => void (added.current = onAdded));

  const keep = (taps: Tap[]) => {
    queue.current = taps;
    setWaiting(taps.map(({ drink }) => drink));
  };

  async function run() {
    if (running.current) return;
    running.current = true;
    setFailure(undefined);
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    try {
      for (let next = queue.current[0]; next; next = queue.current[0]) {
        const result = await addWater(next.drink, next.key);
        keep(queue.current.slice(1));
        added.current(result);
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const again = canRetry(error);
      setFailure({ error, drinks: queue.current.map(({ drink }) => drink), again });
      if (!again) keep([]);
    } finally {
      clearTimeout(timer);
      running.current = false;
      setSlow(false);
    }
  }

  return {
    /** Gönderilmeyi bekleyenler; yalnızca bekleyiş uzadıysa. */
    waiting: slow ? waiting : [],
    failure,
    add(drink: NewDrink) {
      keep([...queue.current, { key: crypto.randomUUID(), drink }]);
      void run();
    },
    retry: () => void run(),
    /** Gönderilemeyenlerden vazgeçer. */
    drop() {
      keep([]);
      setFailure(undefined);
    },
  };
}
