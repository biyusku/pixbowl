import type { ReactNode } from "react";
import type { NutrientSummary, Summary } from "../api.ts";
import { formatNumber, formatPercent } from "../format.ts";
import { leadOf, shortName, STATUSES } from "../labels.ts";
import scene from "../sahne-aksam.png";
import { Bar, Button } from "../ui.tsx";
import { AtLeast, isPartial, Mark, StatusText, targetText } from "./nutrients.tsx";

/**
 * Yazının sığacağı boy: en çok `max`, ama kabın genişliğinden (`reserve` düşülerek) taşmayacak kadar. Gösteri
 * yazısında bir rakam yaklaşık 0,72 em tutar; beş haneli kalori ve dört haneli makro dar ekranda küçülür, taşmaz.
 */
const fit = (max: number, chars: number, reserve = 0) => ({
  fontSize: `min(${max}px, calc((100cqw - ${reserve}px) / ${(chars * 0.72).toFixed(2)}))`,
});

/**
 * Sahne kartı: günün ana cevabı. Gece zemini, piksel resim; üstte kayıt sayısı ve tahmin payı, ortada kalori,
 * hedef varsa hedef satırı ve çubuğu, altta dört makro kutucuğu. Görsel süstür: ekran okuyucuya okunmaz,
 * yüklenmezse yazılar gece zemininde okunur. Kart her durumda aynı en az yükseklikte durur ki resim aynı yere
 * düşsün: güneş hedef satırıyla çubuğun arasında kalır, yazının altına girmez.
 */
export function Scene({ summary }: { summary: Summary }) {
  const lead = leadOf(summary.nutrients);
  if (!lead) return null;
  const macros = summary.nutrients.filter((nutrient) => nutrient.group === lead.group && nutrient !== lead);
  const { percent } = summary.low_confidence_energy;
  return (
    <SceneFrame>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <p className="type-label text-on-night-muted">{summary.entry_count} kayıt</p>
        {percent !== null && percent > 0 && (
          <p className="rounded-full border-[1.5px] border-night-edge bg-night-tile px-3 py-1.5 type-label">
            <span className="sr-only">kalorinin </span>
            {formatPercent(percent)}
            <span className="sr-only"> kadarı</span> tahmin
          </p>
        )}
      </div>
      <Energy lead={lead} summary={summary} />
      {lead.target && (
        <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-semibold">
          <span>
            {capitalize(targetText(lead)!)}
            {lead.target_percent !== null && `, ${formatPercent(lead.target_percent)}`}
          </span>
          {lead.status && <StatusText status={lead.status} tone="night" />}
        </p>
      )}
      <div className="min-h-6 grow" />
      {lead.target && (
        <div className="mb-3.5">
          <Bar nutrient={lead} tone="night" size="thick" />
        </div>
      )}
      <dl className="grid grid-cols-4 gap-2">
        {macros.map((nutrient) => (
          <Tile key={nutrient.key} nutrient={nutrient} partial={isPartial(nutrient, summary)} />
        ))}
      </dl>
    </SceneFrame>
  );
}

/**
 * Kartın çerçevesi: gece zemini, piksel resim, üstten ve alttan koyulaşan geçiş. Her sayfada en fazla bir tane.
 * Resim süstür (alt metni boş); yüklenmezse zemin gecedir.
 */
function SceneFrame({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Günün özeti"
      className="relative isolate flex min-h-[23rem] flex-col overflow-hidden rounded-card border-2 border-card bg-night px-[18px] pt-5 pb-4 text-on-night shadow-warm ring-1 ring-line @container"
    >
      <img
        src={scene}
        alt=""
        data-scene
        className="pointer-events-none absolute inset-0 -z-20 size-full object-cover object-bottom [image-rendering:pixelated]"
      />
      <div aria-hidden className="absolute inset-0 -z-10 scene-shade" />
      {children}
    </section>
  );
}

/**
 * Kaydı olmayan gün: boş ekran bir davettir. Ne olduğunu söyler, sıfır göstermez, eklemeye götürür. Aynı sahne
 * kartında durur; sayfanın tek gösterişli yeri yine odur.
 */
export function EmptyScene({ onAdd }: { onAdd: () => void }) {
  return (
    <SceneFrame>
      <p className="mt-2 type-display text-section text-balance">Bu günde kayıt yok.</p>
      <p className="mt-3 max-w-[30ch] text-on-night-muted">
        Yediğini eklediğinde kalori, makrolar, eksik ve aşılan besinler burada görünür.
      </p>
      <div className="min-h-6 grow" />
      <Button onClick={onAdd}>İlk kaydı ekle</Button>
    </SceneFrame>
  );
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);

function Energy({ lead, summary }: { lead: NutrientSummary; summary: Summary }) {
  if (lead.total === null) {
    return <p className="mt-4 type-display text-section">{lead.name} verisi yok</p>;
  }
  const number = formatNumber(lead.total);
  return (
    <p className="mt-4 flex items-baseline gap-2 whitespace-nowrap">
      <span className="sr-only">{lead.name} </span>
      <strong className="type-display tabular-nums" style={fit(68, number.length + (isPartial(lead, summary) ? 1 : 0), 72)}>
        {isPartial(lead, summary) && <AtLeast />}
        {number}
      </strong>
      <span className="type-display text-[22px]">{lead.unit}</span>
    </p>
  );
}

const TILE_EDGE: Record<NonNullable<NutrientSummary["status"]>, string> = {
  low: "border-night-low",
  met: "border-night-met",
  over: "border-night-over",
  neutral: "border-night-edge",
};

/**
 * Makro kutucuğu: değer ve birim, altında adı; hedefi varsa ince çubuk ve durum. Ekran okuyucu önce adı okur,
 * gözle önce değer görünür. Durumun rengi çerçevede, ama hep işaret ve yazıyla birlikte.
 */
function Tile({ nutrient, partial }: { nutrient: NutrientSummary; partial: boolean }) {
  const { total, unit, status } = nutrient;
  const short = shortName(nutrient);
  const number = total === null ? null : formatNumber(total);
  return (
    <div
      className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border-[1.5px] bg-night-tile px-1.5 pt-2.5 pb-2 text-center @container ${TILE_EDGE[status ?? "neutral"]}`}
    >
      <dt className="order-2 w-full truncate type-label text-[10px] text-on-night-muted">
        {short === nutrient.name ? (
          nutrient.name
        ) : (
          <>
            <span aria-hidden>{short}</span>
            <span className="sr-only">{nutrient.name}</span>
          </>
        )}
      </dt>
      <dd className="order-1 whitespace-nowrap">
        {number === null ? (
          <span className="text-sm text-on-night-muted">veri yok</span>
        ) : (
          <span className="type-display tabular-nums" style={fit(22, number.length + (partial ? 2 : 1))}>
            {partial && <AtLeast />}
            {number}
            <span className="text-[0.55em] font-extrabold tracking-normal"> {unit}</span>
          </span>
        )}
      </dd>
      {nutrient.target && (
        <dd className="order-3 flex w-full flex-col items-center gap-1.5">
          <div className="w-full">
            <Bar nutrient={nutrient} tone="night" size="thin" />
          </div>
          {status && STATUSES[status] && (
            <span className="inline-flex items-center gap-1 text-[11px] leading-none font-semibold">
              <Mark status={status} tone="night" />
              {STATUSES[status]}
            </span>
          )}
        </dd>
      )}
    </div>
  );
}
