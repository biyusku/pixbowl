import type { ComponentProps, MouseEvent } from "react";
import { useSyncExternalStore } from "react";
import { type Href, PAGE, type PagePath } from "../server/http/pages.ts";
import { servedVersion } from "./version.ts";

/**
 * Bu geçiş tam yükleme mi olmalı? Yalnızca sunucudaki sürüm sayfanınkinden farklıysa. Açık pencerede yarım bir
 * form olabilir; bağlantı yokken de yükleme sayfayı elden alırdı: ikisinde de sonraki geçişi bekler.
 */
function shouldLoadAnew() {
  const own = document.querySelector<HTMLMetaElement>('meta[name="site-version"]')?.content;
  const served = servedVersion();
  return own && served && own !== served && navigator.onLine && !document.querySelector("dialog[open]");
}

const subscribe = (onChange: () => void) => {
  // Kendi gönderdiğimiz olay değil, tarayıcının geri ve ileri düğmesiyse o da bir sayfa geçişidir.
  const changed = (event: PopStateEvent) => (event.isTrusted && shouldLoadAnew() ? location.reload() : onChange());
  addEventListener("popstate", changed);
  return () => removeEventListener("popstate", changed);
};

/** Adres çubuğundaki yol ve sorgu. Değişince onu kullanan bileşen yeniden çizilir. */
export function useAddress(): URL {
  return new URL(useSyncExternalStore(subscribe, () => location.href));
}

/**
 * Kabuğun sayfaları arasında, sayfayı yeniden yüklemeden geçer. `state`: açılan sayfaya bir kerelik istek.
 * Sunucuda yeni bir sürüm varsa aynı adres tam yüklenir; istek geçmiş kaydında durduğu için yüklemeden sağ çıkar.
 */
export function navigate(to: Href, { state = null, replace = false }: { state?: string | null; /** Geri tuşu bu sayfaya dönmesin. */ replace?: boolean } = {}) {
  if (replace) history.replaceState(state, "", to);
  else history.pushState(state, "", to);
  if (shouldLoadAnew()) return location.reload();
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

/** Bugün sayfasında o gün. */
export const dayPage = (day: string, today: string): Href => (day === today ? PAGE.today : `${PAGE.today}?day=${day}`);

/** Aynı sorguyla öteki sayfa: asistanını bağlayanın imzalı isteği adreste taşınır. */
export const withSearch = (page: PagePath) => `${page}${location.search as "" | `?${string}`}` as const;

/** Sayfaya bu istekle mi gelindi? Sorulunca silinir: yenileme ve geri tuşu aynı isteği yinelemez. */
export function takeState(state: string): boolean {
  if (history.state !== state) return false;
  history.replaceState(null, "");
  return true;
}

export function Link({ href, state, ...props }: ComponentProps<"a"> & { href: Href; /** Açılan sayfanın geçmiş kaydına yazılan söz. */ state?: string }) {
  const follow = (event: MouseEvent) => {
    // Yeni sekmede açma gibi tarayıcı davranışları bozulmasın.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href, { state });
  };
  return <a {...props} href={href} onClick={follow} />;
}
