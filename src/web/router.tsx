import type { ComponentProps, MouseEvent } from "react";
import { useSyncExternalStore } from "react";

const subscribe = (changed: () => void) => {
  addEventListener("popstate", changed);
  return () => removeEventListener("popstate", changed);
};

/** Adres çubuğundaki yol ve sorgu. Değişince onu kullanan bileşen yeniden çizilir. */
export function useAddress(): URL {
  return new URL(useSyncExternalStore(subscribe, () => location.href));
}

/** Kabuğun sayfaları arasında, sayfayı yeniden yüklemeden geçer. `state`: açılan sayfaya bir kerelik istek. */
export function navigate(to: string, state: string | null = null) {
  history.pushState(state, "", to);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

/** Sayfaya bu istekle mi gelindi? Sorulunca silinir: yenileme ve geri tuşu aynı isteği yinelemez. */
export function takeState(state: string): boolean {
  if (history.state !== state) return false;
  history.replaceState(null, "");
  return true;
}

export function Link({ href, ...props }: ComponentProps<"a"> & { href: string }) {
  const follow = (event: MouseEvent) => {
    // Yeni sekmede açma gibi tarayıcı davranışları bozulmasın.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  };
  return <a {...props} href={href} onClick={follow} />;
}
