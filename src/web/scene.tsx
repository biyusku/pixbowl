import type { ReactNode } from "react";
import { formatNumber } from "./format.ts";
import { AtLeast } from "./status.tsx";

/* Sahne kartının ortak parçaları: çerçevesi ve ana sayısı. Her sayfa kendi resmini ve içeriğini verir. */

type SceneFrameProps = { label: string; image: string; dim?: boolean; shrinks?: boolean; children: ReactNode };

/**
 * Sahne kartının çerçevesi: gece zemini, piksel resim, üstünde koyulaşan geçiş; kenarsız ve gölgesiz. Yüksekliği
 * içeriğinden gelir. Her sayfada en fazla bir tane. Resim süstür (alt metni boş); yüklenmezse zemin gecedir.
 * Dar ekranda da 390 px'teki boyunda kalır ki güneş yazının altına kaymasın; `shrinks` verilirse kartla küçülür (ay
 * daha sağdadır, küçülmezse karttan çıkar). `dim`: yazı resmin açık yerine uzanıyor; resim bütünüyle, her yerinde
 * eşit kararır. Klavye odağı burada krem çizilir: mürekkep gecede görünmez.
 */
export function SceneFrame({ label, image, dim = false, shrinks = false, children }: SceneFrameProps) {
  return (
    <section
      aria-label={label}
      className="relative isolate overflow-hidden rounded-scene bg-night px-[18px] pt-[17px] pb-[15px] text-on-night @container [&_:focus-visible]:outline-on-night"
    >
      <img
        src={image}
        alt=""
        data-scene
        className={`pointer-events-none absolute top-[73%] left-0 -z-20 h-auto max-w-none -translate-y-[73%] [image-rendering:pixelated] ${shrinks ? "w-[120%]" : "w-[max(120%,430px)]"}`}
      />
      {dim && <div aria-hidden className="absolute inset-0 -z-10 bg-night/65" />}
      <div aria-hidden className="absolute inset-0 -z-10 scene-shade" />
      {children}
    </section>
  );
}

/**
 * Yazının sığacağı boy: en çok `max`, ama kabın genişliğinden (`reserve` düşülerek) taşmayacak kadar. `em` bir
 * rakamın yaklaşık genişliğidir; beş haneli kalori ve dört haneli makro dar ekranda küçülür, taşmaz.
 */
export const fit = (max: string, em: number, chars: number, reserve = 0) => ({
  fontSize: `min(${max}, calc((100cqw - ${reserve}px) / ${(chars * em).toFixed(2)}))`,
});

/** Ana sayının uzunluğu, "≥" dahil: "1.982" 5, "≥12.345" 7. */
const lengthOf = (value: number, partial: boolean) => formatNumber(value).length + (partial ? 1 : 0);

/** Altı ve daha çok karakterli ana sayının birimi resmin açık yerine düşer; resim `dim` ile kararır. */
export const reachesSun = (value: number, partial = false) => lengthOf(value, partial) >= 6;

type MainNumberProps = { name: string; value: number; unit: string; partial?: boolean; children?: ReactNode };

/** Sahne kartının ana sayısı ve birimi; adını yalnızca ekran okuyucu duyar. `children` birimin yanına gelir. */
export function MainNumber({ name, value, unit, partial = false, children }: MainNumberProps) {
  return (
    <span className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="sr-only">{name} </span>
      {/* 375 px'lik telefonda kartın içi 307 px'tir; ondan darda sayı bir boy küçüktür. */}
      <strong
        className="type-display tabular-nums [--main:46px] @min-[307px]:[--main:50px]"
        style={fit("var(--main)", 0.72, lengthOf(value, partial), 60)}
      >
        {partial && <AtLeast />}
        {formatNumber(value)}
      </strong>
      {/* 19 px kalın yazı "büyük"tür: resmin açık yerine yaklaşınca da okunur kalır. */}
      <span className="type-display text-[19px] leading-none">{unit}</span>
      {children}
    </span>
  );
}
