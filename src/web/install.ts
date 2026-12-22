import { useSyncExternalStore } from "react";

/*
 * Ana ekrana ekleme. Chrome ekleme penceresini bir olayla sunar; olay sayfa açılır açılmaz, Hesap sayfası
 * açılmadan çok önce gelebilir. O yüzden site yüklenirken (main.tsx) dinlenir ve burada saklanır.
 */

/** Yalnızca Chrome ailesinde olan, bu yüzden TypeScript'in DOM tiplerinde bulunmayan olay. */
type InstallOffer = Event & { prompt: () => Promise<unknown> };

let offer: InstallOffer | undefined;
const watchers = new Set<() => void>();
function keep(next: InstallOffer | undefined) {
  offer = next;
  for (const changed of watchers) changed();
}

export function watchInstallOffer() {
  addEventListener("beforeinstallprompt", (event) => {
    // Chrome'un kendiliğinden çıkan şeridi yerine Hesap sayfasındaki düğme.
    event.preventDefault();
    keep(event as InstallOffer);
  });
  addEventListener("appinstalled", () => keep(undefined));
}

/** Tarayıcının penceresini açar. Teklif bir kez kullanılır; kullanıcı vazgeçerse Chrome yenisini gönderir. */
export function install() {
  const current = offer;
  keep(undefined);
  void current?.prompt();
}

const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPad kendini Mac diye tanıtır; dokunmatik ekranından anlaşılır. */
const isAppleTouch = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function wayToInstall(): "offer" | "share" | null {
  if (isStandalone()) return null;
  if (offer) return "offer";
  return isAppleTouch() ? "share" : null;
}

const subscribe = (changed: () => void) => {
  watchers.add(changed);
  return () => watchers.delete(changed);
};

/** Ana ekrana nasıl eklenir: tarayıcının penceresiyle, iPhone'un Paylaş menüsünden, ya da (zaten ekliyse, yol yoksa) null. */
export const useWayToInstall = () => useSyncExternalStore(subscribe, wayToInstall);
