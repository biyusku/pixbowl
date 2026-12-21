import type { ComponentProps, ReactNode } from "react";
import type { NutrientSummary } from "./api.ts";
import { barGeometry } from "./bar.ts";

/*
 * Tasarım dilinin ortak parçaları (docs/tasarim.md, "Parçalar"). Sayfalar renk ve ölçü yazmaz, bunları kullanır.
 * Form parçaları ve alttan açılan pencere form.tsx'te.
 */

/** Kabuğun dışındaki tek işlik sayfalar: giriş, kurulum, onay, hata. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <h1 className={titleClass}>{title}</h1>
      {children}
    </main>
  );
}

/** Sayfa adı: gösteri yazısı, 42 px. Uzun gün adı alt satıra iner, taşmaz. */
export const titleClass = "type-display text-page text-balance break-words";
/** Etiket rolünde kısa bilgi: tarih, sayaç, birim. Kaynakta olağan yazılır, büyütmeyi CSS yapar. */
export const labelClass = "type-label text-muted";

type ButtonProps = ComponentProps<"button"> & { secondary?: boolean };

/**
 * Ana düğme hap biçimli, turuncu, gösteri yazılı; sayfada ya da pencerede bir tane olur.
 * İkincil düğme kart renginde, çizgili, köşesi 14.
 */
export function Button({ secondary, className = "w-full", ...props }: ButtonProps) {
  const look = secondary
    ? "min-h-12 rounded-control border-[1.5px] border-line bg-card px-4 font-semibold"
    : "min-h-14 rounded-full bg-ember px-6 type-display text-lg text-on-ember";
  return (
    <button type="button" {...props} className={`${look} disabled:opacity-60 ${className}`} />
  );
}

/**
 * Bölüm başlığı: üstte turuncu etiket, altında gösteri yazısıyla başlık. Etiket bilgi taşır ("6 besin");
 * söyleyecek bilgi yoksa konmaz. Ekran okuyucu önce başlığı okusun diye etiket kaynakta başlıktan sonradır.
 */
export function SectionHeading({ id, label, children }: { id: string; label?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col-reverse gap-2 px-1">
      <h2 id={id} className="type-display text-section text-balance">
        {children}
      </h2>
      {label && <p className="type-label text-ember-text">{label}</p>}
    </div>
  );
}

/** Kare düğme: 48 px, köşe 14, kart renginde. Yalnızca simge taşır; adı `label`'dır ve ekran okuyucu onu okur. */
export const squareClass =
  "grid size-12 shrink-0 place-items-center rounded-control border-[1.5px] border-line bg-card text-ink";

export function SquareButton({ label, ...props }: Omit<ComponentProps<"button">, "aria-label"> & { label: string }) {
  return <button type="button" {...props} aria-label={label} className={squareClass} />;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-field border-2 border-over bg-card px-4 py-3 font-semibold text-over">
      {children}
    </p>
  );
}

/** Açık kart: kart rengi, 1,5 px çizgi, köşe 22, sıcak gölge. Kart içinde kart olmaz; satırlar çizgiyle ayrılır. */
export const cardClass = "rounded-card border-[1.5px] border-line bg-card shadow-warm";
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
  day: { track: "bg-track", band: "bg-line", cut: "bg-card", limit: "bg-ink" },
  night: { track: "bg-night-track", band: "bg-night-band", cut: "bg-night", limit: "bg-on-night" },
};

const BAR_SIZE = { thin: "h-[5px]", medium: "h-2.5", thick: "h-3" };

/**
 * Hedefe göre ilerleme; kalın, tam yuvarlak uçlu. `around` hedefte tamam aralığı yolda açık bir bant ve iki
 * kertiktir, `max` hedefte sınır bir çizgidir. Değer ölçeği aşarsa çubuk dolar ve ucu sivrilir, kartı
 * taşırmaz. Hedefi olmayan besinde çubuk yoktur: boş çubuk "eksik" gibi okunur.
 */
export function Bar({
  nutrient: { target, target_percent: percent, status, met_range },
  tone = "day",
  size = "medium",
}: {
  nutrient: Pick<NutrientSummary, "target" | "target_percent" | "status" | "met_range">;
  tone?: "day" | "night";
  size?: keyof typeof BAR_SIZE;
}) {
  if (!target || percent === null || !status) return null;
  const { fill, overflow, band, limit } = barGeometry(percent, target.type, met_range);
  const look = BAR_LOOK[tone];
  const at = (value: number) => ({ left: `${value}%` });
  return (
    <div aria-hidden className={`relative ${BAR_SIZE[size]}`} data-bar={overflow ? "taşıyor" : undefined}>
      <div className={`absolute inset-0 overflow-hidden rounded-full ${look.track}`}>
        {band && <div className={`absolute inset-y-0 ${look.band}`} style={{ ...at(band.from), width: `${band.to - band.from}%` }} />}
        <div
          className={`relative h-full rounded-full transition-[width] duration-300 ${FILLS[tone][status]} ${overflow ? "rounded-r-none [clip-path:polygon(0_0,calc(100%-9px)_0,100%_50%,calc(100%-9px)_100%,0_100%)]" : ""}`}
          style={{ width: `${fill}%` }}
        />
        {band &&
          [band.from, band.to].map((edge) => (
            <div key={edge} className={`absolute inset-y-0 w-[3px] -translate-x-1/2 ${look.cut}`} style={at(edge)} />
          ))}
      </div>
      {limit !== null && <div className={`absolute -inset-y-1 w-0.5 -translate-x-1/2 ${look.limit}`} style={at(limit)} />}
    </div>
  );
}
