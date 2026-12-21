import type { NutrientSummary, Summary } from "../api.ts";
import { formatAmount, formatPercent } from "../format.ts";
import { GROUPS, STATUSES } from "../labels.ts";
import { Bar, cardClass, SectionHeading } from "../ui.tsx";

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
export function AtLeast() {
  return (
    <>
      <svg viewBox="0 0 10 12" aria-hidden data-at-least className="mr-[0.15em] inline h-[0.6em] w-[0.5em] align-[0.05em]">
        <path d="M1.5 1.5 8.5 4.5 1.5 7.5M1.5 10.5h7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">en az </span>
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
      {isPartial(nutrient, summary) && <span className="font-normal text-muted">en az </span>}
      {formatAmount(nutrient.total, nutrient.unit)}
    </>
  );
}

const TILES = {
  over: { title: "Aşılan", track: "bg-card border-2 border-over", fill: "bg-over-fill", border: "border-over" },
  low: { title: "Eksik", track: "bg-card", fill: "bg-low-fill", border: "border-low" },
} as const;

/** Aşılan ve eksik besinler, kendi doluluğu kadar boyanmış kutularda: kaydırmadan ve okumadan görülsün. */
export function Attention({ summary }: { summary: Summary }) {
  const rest = summary.nutrients.filter(({ group }) => group !== "macro");
  const unknown = rest.filter(({ target, total }) => target && total === null);
  const tiles = (["over", "low"] as const).map((status) => ({ status, list: rest.filter((n) => n.status === status) }));
  return (
    <div className="flex flex-col gap-4">
      {tiles.map(({ status, list }) => {
        if (list.length === 0) return null;
        const { title, track, fill, border } = TILES[status];
        return (
          <section key={status} aria-labelledby={`dikkat-${status}`}>
            <h2 id={`dikkat-${status}`} className="mb-2 flex items-center gap-1.5 font-bold">
              <Mark status={status} />
              {title}
            </h2>
            <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {list.map((nutrient) => (
                <li
                  key={nutrient.key}
                  className={`relative isolate overflow-hidden rounded-lg border px-2 py-1 leading-tight ${track} ${border} ${isPartial(nutrient, summary) ? "border-dashed" : ""}`}
                >
                  <div
                    aria-hidden
                    className={`absolute inset-y-0 left-0 -z-10 transition-[width] duration-300 ${fill}`}
                    style={{ width: `${Math.min(100, nutrient.target_percent ?? 0)}%` }}
                  />
                  <span className="block truncate text-sm [font-stretch:80%]">{nutrient.name}</span>
                  <span className="block font-bold">
                    {isPartial(nutrient, summary) && <span className="sr-only">en az </span>}
                    {formatPercent(nutrient.target_percent ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {tiles.some(({ list }) => list.some((nutrient) => isPartial(nutrient, summary))) && (
        <p className="text-sm text-muted">Kesik çerçeve: bazı kayıtlarda verisi yok, gerçek değer daha yüksek olabilir.</p>
      )}
      {unknown.length > 0 && (
        <p className="text-sm">
          <span className="text-muted">Veri yok:</span> {unknown.map(({ name }) => name).join(", ")}
        </p>
      )}
    </div>
  );
}

/** Bütün besinler, gruplarıyla: miktar, hedef ve verinin ne kadarının bilindiği. */
export function AllNutrients({ summary }: { summary: Summary }) {
  return (
    <section aria-labelledby="besinler" className="flex flex-col gap-3">
      <SectionHeading id="besinler" label={`${summary.nutrients.length} besin`}>
        Bütün besinler
      </SectionHeading>
      {(Object.keys(GROUPS) as NutrientSummary["group"][]).map((group) => {
        const nutrients = summary.nutrients.filter((nutrient) => nutrient.group === group);
        if (nutrients.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`grup-${group}`} className={cardClass}>
            <h3 id={`grup-${group}`} className="px-4 pt-3 font-bold">
              {GROUPS[group]}
            </h3>
            <ul className="divide-y divide-line">
              {nutrients.map((nutrient) => (
                <li key={nutrient.key} aria-label={nutrient.name} className="flex flex-col gap-1.5 px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span>
                      {nutrient.name}
                      {/* Verisi olmayan besin tek satırda kalır, dolu olanların önüne geçmez. */}
                      {nutrient.total === null && nutrient.target && (
                        <span className="ml-2 text-sm text-muted">{targetText(nutrient)}</span>
                      )}
                    </span>
                    <span className="text-right font-semibold">
                      <Total nutrient={nutrient} summary={summary} />
                    </span>
                  </div>
                  <Bar nutrient={nutrient} />
                  {nutrient.total !== null && (nutrient.target || isPartial(nutrient, summary)) && (
                    <div className="flex flex-wrap justify-between gap-x-3 text-sm text-muted">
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
    </section>
  );
}
