import type { NutrientSummary, Summary } from "../api.ts";
import { formatAmount, formatPercent } from "../format.ts";
import { GROUPS, STATUSES } from "../labels.ts";
import { ChevronDownIcon } from "../icons.tsx";
import { Bar, cardClass, labelClass, SectionHeading } from "../ui.tsx";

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
    <svg viewBox="0 0 12 12" aria-hidden data-mark={status} className={`inline size-3 shrink-0 ${mark[tone]}`}>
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

export const targetText = ({ target, unit }: NutrientSummary) =>
  target && `${target.type === "max" ? "sınır" : "hedef"} ${formatAmount(target.amount, unit)}`;

/** Değeri bazı kayıtlarda bilinmiyor: toplam, gerçeğin alt sınırıdır. */
export const isPartial = (nutrient: NutrientSummary, summary: Summary) =>
  nutrient.total !== null && nutrient.entries_with_data < summary.entry_count;

function Total({ nutrient, summary }: { nutrient: NutrientSummary; summary: Summary }) {
  if (nutrient.total === null) return <span className="font-normal text-muted">veri yok</span>;
  return (
    <>
      {isPartial(nutrient, summary) && <AtLeast />}
      {formatAmount(nutrient.total, nutrient.unit)}
    </>
  );
}

const ATTENTION = {
  over: { title: "Aşılan", text: "text-over" },
  low: { title: "Eksik", text: "text-low" },
} as const;

/**
 * Dikkat çekenler: aşılan ve eksik besinler tek açık kartta, iki grup halinde; her satırda ad, yüzde ve kalın
 * çubuk. Verisi hiç olmayan hedefli besinler kartın altında tek satırdadır. Aşılan da eksik de yoksa bölüm yoktur.
 */
export function Attention({ summary }: { summary: Summary }) {
  const rest = summary.nutrients.filter(({ group }) => group !== "macro");
  const unknown = rest.filter(({ target, total }) => target && total === null);
  // Sıra yalnızca gösterimdir: aşılanda en çok aşılan, eksikte en eksik başta. Yüzdeler sunucudan gelir.
  const percent = (nutrient: NutrientSummary) => nutrient.target_percent ?? 0;
  const groups = (["over", "low"] as const)
    .map((status) => ({
      status,
      list: rest
        .filter((nutrient) => nutrient.status === status)
        .sort((a, b) => (status === "over" ? percent(b) - percent(a) : percent(a) - percent(b))),
    }))
    .filter(({ list }) => list.length > 0);
  if (groups.length === 0) return null;
  const shown = groups.flatMap(({ list }) => list);
  const anyPartial = shown.some((nutrient) => isPartial(nutrient, summary));
  return (
    <section aria-labelledby="dikkat" className="flex flex-col gap-3.5">
      <SectionHeading id="dikkat" label={`${shown.length} besin`}>
        Dikkat çekenler
      </SectionHeading>
      <div className={`${cardClass} divide-y-[1.5px] divide-line`}>
        {groups.map(({ status, list }) => (
          <section key={status} aria-labelledby={`dikkat-${status}`} className="px-[18px] pt-4 pb-1.5">
            <h3 id={`dikkat-${status}`} className={`flex items-center gap-2 type-label ${ATTENTION[status].text}`}>
              <Mark status={status} />
              {ATTENTION[status].title}
            </h3>
            <ul className="divide-y divide-line">
              {list.map((nutrient) => (
                <li key={nutrient.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3">
                  <span className="min-w-0 font-semibold break-words">{nutrient.name}</span>
                  <span className="row-span-2 min-w-[5.5rem] text-right type-display text-xl whitespace-nowrap tabular-nums">
                    {isPartial(nutrient, summary) && <AtLeast />}
                    {formatPercent(percent(nutrient))}
                  </span>
                  <div className="mt-2">
                    <Bar nutrient={nutrient} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {(anyPartial || unknown.length > 0) && (
          <div className="flex flex-col gap-1 px-[18px] pt-3 pb-4 text-sm text-muted">
            {anyPartial && (
              <p>
                <AtLeast spoken={false} />
                <span className="sr-only">"En az" </span>
                işaretli değerin bazı kayıtlarda verisi yok; gerçek değer daha yüksek olabilir.
              </p>
            )}
            {unknown.length > 0 && (
              <p>
                Veri yok: <span className="text-ink">{unknown.map(({ name }) => name).join(", ")}</span>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Bütün besinler: kapalı gelen tek kart. Açılınca besinler gruplarıyla; her satırda miktar, hedefe göre çubuk,
 * yüzde, hedef ve durum, verisi eksikse kaç kayıtta bilindiği.
 */
export function AllNutrients({ summary }: { summary: Summary }) {
  return (
    <section aria-label="Bütün besinler">
      <details className={`group ${cardClass}`}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-[18px] py-4 font-semibold -outline-offset-2 [&::-webkit-details-marker]:hidden">
          {summary.nutrients.length} besinin hepsi
          <span className="transition-transform duration-200 group-open:rotate-180">
            <ChevronDownIcon />
          </span>
        </summary>
        {(Object.keys(GROUPS) as NutrientSummary["group"][]).map((group) => {
          const nutrients = summary.nutrients.filter((nutrient) => nutrient.group === group);
          if (nutrients.length === 0) return null;
          return (
            <section key={group} aria-labelledby={`grup-${group}`} className="border-t-[1.5px] border-line px-[18px] pt-4 pb-1">
              <h3 id={`grup-${group}`} className={labelClass}>
                {GROUPS[group]}
              </h3>
              <ul className="divide-y divide-line">
                {nutrients.map((nutrient) => (
                  <li key={nutrient.key} aria-label={nutrient.name} className="flex flex-col gap-2 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-semibold break-words">
                        {nutrient.name}
                        {/* Verisi olmayan besin tek satırda kalır, dolu olanların önüne geçmez. */}
                        {nutrient.total === null && nutrient.target && (
                          <span className="ml-2 text-sm font-medium text-muted">{targetText(nutrient)}</span>
                        )}
                      </span>
                      <span className="shrink-0 text-right font-bold whitespace-nowrap tabular-nums">
                        <Total nutrient={nutrient} summary={summary} />
                      </span>
                    </div>
                    <Bar nutrient={nutrient} />
                    {nutrient.total !== null && (nutrient.target || isPartial(nutrient, summary)) && (
                      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-muted">
                        <span>
                          {nutrient.target_percent !== null && `${formatPercent(nutrient.target_percent)}, `}
                          {targetText(nutrient)}
                          {isPartial(nutrient, summary) && (
                            <span className="block">
                              {summary.entry_count} kayıttan {nutrient.entries_with_data} tanesinde verisi var
                            </span>
                          )}
                        </span>
                        {nutrient.status && <StatusText status={nutrient.status} />}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </details>
    </section>
  );
}
