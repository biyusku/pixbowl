import type { ReactNode } from "react";
import scene from "./sahne-aksam.png";

/*
 * Sahnenin kart olmadığı sayfaların parçaları: giriş, tanıtım ve "bağlandı" ekranı (docs/tasarim.md). Telefonda resim üstte,
 * yazı altındadır. 1024 pikselden genişte resim ekranın sol yarısında durur, yazılar sağ yarıda akar.
 */

/** Sayfanın kendisi. Yazısı tek ekranlık sayfada `centeredClass` da eklenir. */
export const welcomeClass = "mx-auto w-full max-w-md lg:max-w-none lg:pl-[50%]";
export const centeredClass = "flex min-h-svh flex-col lg:justify-center";
/** Yazıların sütunu; kenar boşluklarıyla birlikte 520 piksel, büyütülen yazıyla o da büyür. */
export const columnClass = "px-5 lg:mx-auto lg:w-full lg:max-w-[32.5rem]";

/** Resim, bulunduğu kutunun boş kalan yüksekliğini doldurur. `short`: altında form var, resme az yer kalır. */
export const WelcomeScene = ({ short }: { short?: boolean }) => (
  <div aria-hidden className={`relative ${short ? "min-h-[150px]" : "min-h-[220px]"} flex-1 overflow-hidden bg-night lg:fixed lg:inset-y-0 lg:right-1/2 lg:left-0`}>
    <div
      // Resmin düz karanlık alt çeyreği kutudan taşırılıp kesilir. Kutu basıksa ateşin olduğu yer görünür.
      className="absolute inset-x-0 top-0 h-[128%] bg-cover bg-position-[74%_74%] bg-no-repeat [image-rendering:pixelated] lg:bg-position-[74%_0]"
      style={{ backgroundImage: `url(${scene})` }}
    />
  </div>
);

/** Kişinin asistanına yazdığı ileti. */
export const saidClass = "ml-auto max-w-[88%] rounded-card rounded-br-[5px] bg-ink px-4 py-3 text-paper";

/** Tek ekranlık sayfanın yazıları: ad, tek cümle, tek iş. */
export const WelcomeText = ({ children }: { children: ReactNode }) => (
  <div className={`${columnClass} pt-[26px] pb-[max(1.875rem,env(safe-area-inset-bottom))]`}>{children}</div>
);
export const welcomeTitleClass = "type-display text-welcome lg:text-welcome-wide";
