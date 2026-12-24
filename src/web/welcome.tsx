import type { ReactNode } from "react";
import scene from "./sahne-aksam.png";

/*
 * Sahnenin kart olmadığı sayfaların parçaları: giriş, tanıtım ve "Claude bağlandı" (docs/tasarim.md). Telefonda resim üstte,
 * yazı altındadır. 1024 pikselden genişte resim ekranın sol yarısında durur, yazılar sağ yarıda akar.
 */

/** Sayfanın kendisi. Yazısı tek ekranlık sayfada `centeredClass` da eklenir. */
export const welcomeClass = "mx-auto w-full max-w-md lg:max-w-none lg:pl-[50%]";
export const centeredClass = "flex min-h-svh flex-col lg:justify-center";
/** Yazıların sütunu; kenar boşluklarıyla birlikte 520 piksel, büyütülen yazıyla o da büyür. */
export const columnClass = "px-5 lg:mx-auto lg:w-full lg:max-w-[32.5rem]";

/** Resim, bulunduğu kutunun boş kalan yüksekliğini doldurur. `crowded`: hata kutusu ona az yer bırakıyor. */
export const WelcomeScene = ({ crowded }: { crowded?: boolean }) => (
  <div aria-hidden className="relative min-h-[220px] flex-1 overflow-hidden bg-night lg:fixed lg:inset-y-0 lg:right-1/2 lg:left-0">
    <div
      // Az yer kalan boyda görsel yanları kapatmaya yetmez. Genişte resmin düz karanlık alt çeyreği kutudan taşırılıp kesilir.
      className={`absolute inset-0 bg-no-repeat [image-rendering:pixelated] lg:-bottom-[28%] lg:bg-cover lg:bg-position-[74%_0] ${crowded ? "bg-cover bg-center" : "bg-size-[auto_128%] bg-position-[74%_0]"}`}
      style={{ backgroundImage: `url(${scene})` }}
    />
  </div>
);

/** Kişinin Claude'a yazdığı ileti. */
export const saidClass = "ml-auto max-w-[88%] rounded-card rounded-br-[5px] bg-ink px-4 py-3 text-paper";

/** Tek ekranlık sayfanın yazıları: ad, tek cümle, tek iş. */
export const WelcomeText = ({ children }: { children: ReactNode }) => (
  <div className={`${columnClass} pt-[26px] pb-[max(1.875rem,env(safe-area-inset-bottom))]`}>{children}</div>
);
export const welcomeTitleClass = "type-display text-welcome lg:text-welcome-wide";
