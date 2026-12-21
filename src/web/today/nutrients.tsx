import { useEffect, useRef, useState } from "react";
import type { NutrientSummary, Summary } from "../api.ts";
import { formatAmount, formatNumber, formatPercent } from "../format.ts";
import { GROUPS, shortName, STATUSES } from "../labels.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { Bar, cardClass, noteClass, SectionHeading } from "../ui.tsx";

type Status = NonNullable<NutrientSummary["status"]>;

const MARKS: Partial<Record<Status, { path: string; day: string; night: string }>> = {
  over: { path: "M6 1 11.5 11h-11z", day: "fill-over", night: "fill-night-over" },
  low: { path: "M.5 1h11L6 11z", day: "fill-low", night: "fill-night-low" },
  met: { path: "m1 6.5 1.8-1.8L5 6.9l4.7-5L11.5 3.6 5 10.5z", day: "fill-met", night: "fill-night-met" },
};

/** Durumun renk dışındaki işareti: yukarı üçgen aşıldı, aşağı üçgen eksik, onay tamam. Yanında hep yazısı durur. */
export function Mark({ status, tone = "day" }: { status: Status; tone?: "day" | "night" }) {
  const mark = MARKS[status];
  if (!mark) return null;
  return (
    <svg viewBox="0 0 12 12" aria-hidden data-mark={status} className={`inline size-[11px] shrink-0 ${mark[tone]}`}>
      <path d={mark.path} />
    </svg>
  );
}

export function StatusText({ status, tone = "day" }: { status: Status; tone?: "day" | "night" }) {
  if (STATUSES[status] === null) return null;
  return (
    <span className={`inline-flex items-center gap-1 font-semibold ${tone === "day" ? "text-ink" : "text-on-night"}`}>
      <Mark status={status} tone={tone} />
      {STATUSES[status]}
    </span>
  );
}

/**
 * "En az" işareti: toplamın bazı kayıtlarda verisi yok, gerçek değer daha yüksek olabilir. Sayının önünde küçük
 * bir ≥ çizilir (yazı tiplerinde bu harf yok); ekran okuyucu "en az" okur.
 */
export function AtLeast({ spoken = true }: { spoken?: boolean }) {
  return (
    <>
      <svg viewBox="0 0 10 12" aria-hidden data-at-least className="mr-[0.15em] inline h-[0.6em] w-[0.5em] align-[0.05em]">
        <path d="M1.5 1.5 8.5 4.5 1.5 7.5M1.5 10.5h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {spoken && <span className="sr-only">en az </span>}
    </>
  );
}

/** Değeri bazı kayıtlarda bilinmiyor: toplam, gerçeğin alt sınırıdır. */
export const isPartial = (nutrient: NutrientSummary, summary: Summary) =>
  nutrient.total !== null && nutrient.entries_with_data < summary.entry_count;

/** Kapalı listede en çok bu kadar besin görünür; gerisi "Tüm besinler"in arkasındadır. */
const SHOWN = 4;

// Yalnızca gösterim sırası için; yüzdeler sunucudan gelir.
const percentOrZero = ({ target_percent }: NutrientSummary) => target_percent ?? 0;

/** Dikkat isteyen besinler: önce aşılanlar (en çok aşan başta), sonra eksikler (en düşük başta). Makrolar sahne kartındadır. */
function attentionOf(nutrients: NutrientSummary[]) {
  const over = nutrients.filter(({ status }) => status === "over").sort((a, b) => percentOrZero(b) - percentOrZero(a));
  const low = nutrients.filter(({ status }) => status === "low").sort((a, b) => percentOrZero(a) - percentOrZero(b));
  return [...over, ...low];
}

/**
 * Kapalı satırın sağında gizli kalanı söyler: "1 aşılan, 5 eksik daha"; o da yoksa verisi bilinmeyen hedefli besinleri.
 * Hiçbirinin verisi yoksa bunu listedeki cümle söylüyordur, burada yinelenmez.
 */
function restText(hidden: NutrientSummary[], targeted: NutrientSummary[]): string | null {
  const count = (status: Status) => hidden.filter((nutrient) => nutrient.status === status).length;
  const parts = [count("over") > 0 && `${count("over")} aşılan`, count("low") > 0 && `${count("low")} eksik`].filter(Boolean);
  if (parts.length > 0) return `${parts.join(", ")} daha`;
  const unknown = targeted.filter(({ total }) => total === null).length;
  return unknown > 0 && unknown < targeted.length ? `${unknown} besinin verisi yok` : null;
}

/** Eksik ya da aşılan besin yokken ne söylenir. Verisi bilinmeyen besin için "eksik değil" denemez. */
function nothingText(targeted: NutrientSummary[]): string {
  const known = targeted.filter(({ total }) => total !== null).length;
  if (known === 0) return "Kalori ve makrolar dışındaki besinlerin verisi yok.";
  if (known < targeted.length) return "Kalori ve makrolar dışında, verisi olan besinlerde eksik ya da aşılan yok.";
  return "Kalori ve makrolar dışında eksik ya da aşılan besin yok.";
}

/**
 * Besinler, tek yerde. Kapalıyken dikkat isteyen en çok dört besin; "Tüm besinler" aynı kartta hepsini gruplarıyla
 * açar, başlık da onunla değişir. Açınca ve kapatınca odak başlığa gider: basılan satır yerinden kalkar, kullanıcı
 * listenin başında kalır.
 */
export function Nutrients({ summary }: { summary: Summary }) {
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const toggled = useRef(false);

  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const toggle = () => {
    toggled.current = true;
    setOpen(!open);
  };
  const macros = summary.nutrients.filter(({ group }) => group === "macro");
  const rest = summary.nutrients.filter(({ group }) => group !== "macro");
  const targeted = rest.filter(({ target }) => target);
  const attention = attentionOf(rest);
  const shown = attention.slice(0, SHOWN);
  const more = restText(attention.slice(SHOWN), targeted);
  // İşaretin anlamı, sayfada işaret varken bir kez yazar. Sahne kartındaki makrolar da sayılır.
  const marked = (open ? summary.nutrients : [...macros, ...shown]).some((nutrient) => isPartial(nutrient, summary));

  return (
    <section aria-labelledby="besinler" className="flex flex-col">
      <SectionHeading id="besinler" ref={heading}>
        {open ? "Tüm besinler" : targeted.length > 0 ? "Dikkat çekenler" : "Besinler"}
      </SectionHeading>
      <div id="besin-listesi" className={`${cardClass} mt-[11px] px-4 py-1`}>
        {open ? (
          <AllRows summary={summary} />
        ) : shown.length > 0 ? (
          <ul className="divide-y divide-line">
            {shown.map((nutrient) => (
              <AttentionRow key={nutrient.key} nutrient={nutrient} partial={isPartial(nutrient, summary)} />
            ))}
          </ul>
        ) : (
          targeted.length > 0 && <p className="py-3">{nothingText(targeted)}</p>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="besin-listesi"
          onClick={toggle}
          className={`flex min-h-12 w-full items-center justify-between gap-2 text-left font-semibold ${open || targeted.length > 0 ? "border-t border-line" : ""}`}
        >
          {open ? "Daha az göster" : "Tüm besinler"}
          {!open && (
            <span className="flex items-center gap-2 text-sm font-medium text-muted">
              {more}
              <ChevronRightIcon />
            </span>
          )}
        </button>
      </div>
      {marked && (
        <p className={`mt-[9px] ${noteClass}`}>
          <AtLeast spoken={false} />
          <span className="sr-only">"En az" </span>
          işaretli değerin bazı kayıtlarda verisi yok, gerçeği daha yüksek olabilir.
        </p>
      )}
    </section>
  );
}

/** Dikkat satırı: işaret, ad, çubuk, yüzde. Durumu ekran okuyucu yazıyla duyar. */
function AttentionRow({ nutrient, partial }: { nutrient: NutrientSummary; partial: boolean }) {
  const { name, status } = nutrient;
  if (!status) return null;
  const short = shortName(nutrient);
  return (
    <li
      aria-label={name}
      className="grid min-h-11 grid-cols-[11px_104px_1fr_minmax(62px,max-content)] items-center gap-x-2 py-1.5 max-[375px]:grid-cols-[11px_96px_1fr_minmax(62px,max-content)]"
    >
      <Mark status={status} />
      <span className="leading-tight font-semibold break-words">
        <span aria-hidden={short !== name || undefined}>{short}</span>
        {short !== name && <span className="sr-only">{name}</span>}
        <span className="sr-only"> {STATUSES[status]}</span>
      </span>
      <Bar nutrient={nutrient} />
      <span className="text-right type-strong whitespace-nowrap tabular-nums">
        {partial && <AtLeast />}
        {formatPercent(percentOrZero(nutrient))}
      </span>
    </li>
  );
}

const STATUS_TEXT: Record<Status, string> = { low: "text-low", met: "text-met", over: "text-over", neutral: "text-ink" };

/** Bütün besinler, gruplarıyla: ad, miktar ve hedefi, yüzde. Çubuk yoktur; verisi olmayan besin 0 değil "verisi yok" der. */
function AllRows({ summary }: { summary: Summary }) {
  return (Object.keys(GROUPS) as NutrientSummary["group"][]).map((group) => {
    const nutrients = summary.nutrients.filter((nutrient) => nutrient.group === group);
    if (nutrients.length === 0) return null;
    return (
      <section key={group} aria-labelledby={`grup-${group}`} className="not-first:border-t not-first:border-line">
        <h3 id={`grup-${group}`} className="pt-[18px] pb-1.5 text-[15px] type-strong">
          {GROUPS[group]}
        </h3>
        <ul className="divide-y divide-line">
          {nutrients.map((nutrient) => (
            <li
              key={nutrient.key}
              aria-label={nutrient.name}
              className="grid min-h-11 grid-cols-[1fr_auto_minmax(62px,auto)] items-center gap-x-2.5 py-1.5"
            >
              <span className="min-w-0 leading-tight font-semibold break-words">{nutrient.name}</span>
              <span className="text-right text-sm text-muted tabular-nums">
                <AmountText nutrient={nutrient} partial={isPartial(nutrient, summary)} />
              </span>
              <PercentText nutrient={nutrient} />
            </li>
          ))}
        </ul>
      </section>
    );
  });
}

/** "≥ 97 / 120 g". Ekran okuyucu işaret ve çizgi yerine "en az 97 g, hedef 120 g" duyar. */
function AmountText({ nutrient: { total, target, unit }, partial }: { nutrient: NutrientSummary; partial: boolean }) {
  if (total === null) return "verisi yok";
  const goal = target && formatAmount(target.amount, unit);
  return (
    <>
      <span aria-hidden className="whitespace-nowrap">
        {partial && <AtLeast spoken={false} />}
        {goal ? `${formatNumber(total)} / ${goal}` : formatAmount(total, unit)}
      </span>
      <span className="sr-only">
        {`${partial ? "en az " : ""}${formatAmount(total, unit)}`}
        {goal && `, ${target.type === "max" ? "sınır" : "hedef"} ${goal}`}
      </span>
    </>
  );
}

function PercentText({ nutrient: { target_percent: percent, status } }: { nutrient: NutrientSummary }) {
  if (percent === null || !status) return <span />;
  return (
    <span className={`flex items-center justify-end gap-[5px] text-[15px] type-strong whitespace-nowrap tabular-nums ${STATUS_TEXT[status]}`}>
      <Mark status={status} />
      {formatPercent(percent)}
      {STATUSES[status] && <span className="sr-only"> {STATUSES[status]}</span>}
    </span>
  );
}
