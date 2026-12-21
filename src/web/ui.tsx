import type { ComponentProps, ReactNode, Ref } from "react";
import type { NutrientSummary } from "./api.ts";
import { barGeometry } from "./bar.ts";

/*
 * Tasarım dilinin ortak parçaları (docs/tasarim.md, "Parçalar"). Sayfalar renk ve ölçü yazmaz, bunları kullanır.
 * Form parçaları ve alttan açılan pencere form.tsx'te.
 */

/**
 * Sayfa başlığı: gösteri yazısıyla sayfa adı, tek satırlık yer. Yanına ya da üstüne etiket konmaz.
 * Bugün sayfası kendi başlığını kurar (sağında gün düğmeleri var); öteki sayfalar bunu kullanır.
 */
export function PageHeader({ title }: { title: string }) {
  return (
    <header className={headerClass}>
      <h1 className={titleClass}>{title}</h1>
    </header>
  );
}

/** Kabuğun dışındaki tek işlik sayfalar: giriş, kurulum, onay, hata. Gezinme yoktur; başlık kabuktakiyle aynı yerdedir. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-10">
      <PageHeader title={title} />
      {children}
    </main>
  );
}

/** Sayfa başının yeri: en az 52 px, altında çizgi yok. */
export const headerClass = "flex min-h-13 items-center justify-between gap-3 pl-1";
/** Sayfa adı: gösteri yazısı, 27 px. */
export const titleClass = "type-display text-page text-balance break-words";

/** Düğme görünüşü; başka sayfaya götüren bağlantı da düğme gibi görünecekse bunlarla. */
export const primaryClass =
  "inline-flex min-h-14 items-center justify-center rounded-full bg-ember px-6 text-center type-display text-lg text-on-ember";
export const secondaryClass =
  "inline-flex min-h-12 items-center justify-center rounded-control border-[1.5px] border-line bg-card px-4 text-center font-semibold";

type ButtonProps = ComponentProps<"button"> & { secondary?: boolean };

/**
 * Ana düğme hap biçimli, turuncu, gösteri yazılı; sayfada ya da pencerede bir tane olur.
 * İkincil düğme kart renginde, çizgili, köşesi 14.
 */
export function Button({ secondary, className = "w-full", ...props }: ButtonProps) {
  const look = secondary ? secondaryClass : primaryClass;
  return (
    <button type="button" {...props} className={`${look} disabled:opacity-60 ${className}`} />
  );
}

/** Bölüm başlığı: yalnızca başlık. Üstünde ve yanında etiket ya da sayaç olmaz. */
export function SectionHeading({ id, ref, children }: { id: string; ref?: Ref<HTMLHeadingElement>; children: ReactNode }) {
  return (
    <h2
      id={id}
      ref={ref}
      // `ref` verilen başlık odak alabilir: açılan liste kapanınca kullanıcı başına döner.
      tabIndex={ref ? -1 : undefined}
      className="scroll-mt-4 rounded-sm px-1 type-display text-section text-balance"
    >
      {children}
    </h2>
  );
}

/** Simge düğmesi: 48 px, çerçevesiz. Adı `label`'dır ve ekran okuyucu onu okur. */
export const iconButtonClass = "grid size-12 shrink-0 place-items-center rounded-control text-ink";

export function IconButton({ label, ...props }: Omit<ComponentProps<"button">, "aria-label"> & { label: string }) {
  return <button type="button" {...props} aria-label={label} className={iconButtonClass} />;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-field border-2 border-over bg-card px-4 py-3 font-semibold text-over">
      {children}
    </p>
  );
}

/** Açık kart: kart rengi, 1,5 px çizgi, köşe 18, gölgesiz. Kart içinde kart olmaz; satırlar çizgiyle ayrılır. */
export const cardClass = "rounded-card border-[1.5px] border-line bg-card";
/** Kart altı notu: bütün kartı ilgilendiren bilgi, kartın hemen altında bir kez. */
export const noteClass = "px-1 text-[13.5px] leading-snug text-muted";
export const linkClass = "font-semibold text-ink underline decoration-2 underline-offset-4";
/** Giriş kutusu: kart rengi, köşe 18; odakta 2 px mürekkep çerçeve. */
export const inputClass =
  "min-h-14 w-full rounded-field border-2 border-line bg-card px-4 text-base font-medium focus:border-ink focus-visible:outline-none";

type Status = NonNullable<NutrientSummary["status"]>;

/** Durumun dolgu rengi; gece zemininde ayrı değerler. Durum yalnızca renkle söylenmez, yanında işaret ve yazı durur. */
const FILLS: Record<"day" | "night", Record<Status, string>> = {
  day: { low: "bg-low-fill", neutral: "bg-rest", met: "bg-met-fill", over: "bg-over-fill" },
  night: { low: "bg-night-low", neutral: "bg-on-night", met: "bg-night-met", over: "bg-night-over" },
};

const BAR_LOOK = {
  day: { track: "bg-track", band: "bg-line", limit: "bg-ink" },
  night: { track: "bg-night-track", band: "bg-night-band", limit: "bg-on-night" },
};

/**
 * Hedefe göre ilerleme; tam yuvarlak uçlu. `around` hedefte tamam aralığı yolda daha açık bir banttır; `max`
 * hedefte sınır, aşılmış `around` hedefte hedefin yeri bir çizgidir. Değer ölçeği aşarsa çubuk dolar ve ucu sivrilir, kartı
 * taşırmaz. Hedefi olmayan besinde çubuk yoktur: boş çubuk "eksik" gibi okunur.
 */
export function Bar({
  nutrient: { target, target_percent: percent, status, met_range },
  tone = "day",
}: {
  nutrient: Pick<NutrientSummary, "target" | "target_percent" | "status" | "met_range">;
  tone?: "day" | "night";
}) {
  if (!target || percent === null || !status) return null;
  const { fill, overflow, band, limit } = barGeometry(percent, target.type, met_range);
  const look = BAR_LOOK[tone];
  const at = (value: number) => ({ left: `${value}%` });
  return (
    <div aria-hidden className="relative h-2" data-bar={overflow ? "taşıyor" : "içinde"}>
      <div className={`absolute inset-0 overflow-hidden rounded-full ${look.track}`}>
        {band && <div className={`absolute inset-y-0 ${look.band}`} style={{ ...at(band.from), width: `${band.to - band.from}%` }} />}
        <div
          className={`relative h-full rounded-full transition-[width] duration-300 ${FILLS[tone][status]} ${overflow ? "rounded-r-none [clip-path:polygon(0_0,calc(100%-9px)_0,100%_50%,calc(100%-9px)_100%,0_100%)]" : ""}`}
          style={{ width: `${fill}%` }}
        />
      </div>
      {limit !== null && <div className={`absolute -inset-y-1 w-0.5 -translate-x-1/2 ${look.limit}`} style={at(limit)} />}
    </div>
  );
}

/**
 * Sahne kartının sütunlarındaki 4 px'lik çubuk: hedefin ne kadarı dolmuş. Bant, sınır çizgisi ve sivri uç bu boyda
 * okunmaz; hedefin aşıldığını yanındaki işaret söyler.
 */
export function ThinBar({ target_percent: percent, status }: Pick<NutrientSummary, "target_percent" | "status">) {
  if (percent === null || !status) return null;
  return (
    <div aria-hidden className={`h-1 overflow-hidden rounded-full ${BAR_LOOK.night.track}`} data-bar>
      <div className={`h-full rounded-full ${FILLS.night[status]}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

/**
 * Sahne kartının çerçevesi: gece zemini, piksel resim, üstünde koyulaşan geçiş; kenarsız ve gölgesiz. Yüksekliği
 * içeriğinden gelir. Her sayfada en fazla bir tane. Resim süstür (alt metni boş); yüklenmezse zemin gecedir.
 * Dar ekranda da 390 px'teki boyunda kalır ki güneş yazının altına kaymasın. `dim`: yazı resmin açık yerine uzanıyor;
 * resim bütünüyle, her yerinde eşit kararır.
 */
export function SceneFrame({ label, image, dim = false, children }: { label: string; image: string; dim?: boolean; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="relative isolate overflow-hidden rounded-scene bg-night px-[18px] pt-[17px] pb-[15px] text-on-night @container"
    >
      <img
        src={image}
        alt=""
        data-scene
        className="pointer-events-none absolute top-[73%] left-0 -z-20 h-auto w-[max(120%,430px)] max-w-none -translate-y-[73%] [image-rendering:pixelated]"
      />
      {dim && <div aria-hidden className="absolute inset-0 -z-10 bg-night/65" />}
      <div aria-hidden className="absolute inset-0 -z-10 scene-shade" />
      {children}
    </section>
  );
}
