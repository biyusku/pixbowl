import type { NutrientSummary, Summary } from "../api.ts";
import { formatAmount, formatNumber, formatPercent } from "../format.ts";
import { GROUPS, leadOf, STATUSES } from "../labels.ts";
import { cardClass, SectionHeading } from "../ui.tsx";

type Status = NonNullable<NutrientSummary["status"]>;

const MARKS: Partial<Record<Status, { path: string; color: string }>> = {
  over: { path: "M6 1 11.5 11h-11z", color: "fill-over" },
  low: { path: "M.5 1h11L6 11z", color: "fill-low" },
  met: { path: "m1 6.5 1.8-1.8L5 6.9l4.7-5L11.5 3.6 5 10.5z", color: "fill-met" },
};

/** Durumun renk dışındaki işareti: yukarı üçgen aşıldı, aşağı üçgen eksik, onay tamam. Yanında hep yazısı durur. */
function Mark({ status }: { status: Status }) {
  const mark = MARKS[status];
  if (!mark) return null;
  return (
    <svg viewBox="0 0 12 12" aria-hidden className={`inline size-3 shrink-0 ${mark.color}`}>
      <path d={mark.path} />
    </svg>
  );
}

function StatusText({ status }: { status: Status }) {
  if (STATUSES[status] === null) return null;
  return (
    <span className="inline-flex items-center gap-1 font-semibold text-ink">
      <Mark status={status} />
      {STATUSES[status]}
    </span>
  );
}

const FILLS: Record<Status, string> = { low: "bg-low", neutral: "bg-rest", met: "bg-met", over: "bg-over" };

/**
 * Hedefe ya da sınıra göre ilerleme. Hedef çubuğun dolmasıdır. Sınır ise çubuğun üstünde bir çizgidir:
 * altında kalınır, aşılınca dolgu çizgiyi geçer.
 */
function Bar({ nutrient: { target, target_percent: percent, status } }: { nutrient: NutrientSummary }) {
  if (!target || percent === null || !status) return null;
  const isLimit = target.type === "max";
  const end = isLimit ? Math.max(110, percent) : 100;
  return (
    <div aria-hidden className="relative h-1.5">
      <div className="h-full overflow-hidden rounded-full bg-track">
        <div
          className={`h-full rounded-r-full transition-[width] duration-300 ${FILLS[status]}`}
          style={{ width: `${Math.min(100, (percent / end) * 100)}%` }}
        />
      </div>
      {isLimit && <div className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(100 / end) * 100}%` }} />}
    </div>
  );
}

const targetText = ({ target, unit }: NutrientSummary) =>
  target && `${target.type === "max" ? "sınır" : "hedef"} ${formatAmount(target.amount, unit)}`;

/** Değeri bazı kayıtlarda bilinmiyor: toplam, gerçeğin alt sınırıdır. */
const isPartial = (nutrient: NutrientSummary, summary: Summary) =>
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

/** Günün kalorisi ve makroları. Hangi besinlerin öne çıkacağı gruptan ve sıradan gelir. */
export function Headline({ summary }: { summary: Summary }) {
  const lead = leadOf(summary.nutrients);
  if (!lead) return null;
  const macros = summary.nutrients.filter((nutrient) => nutrient.group === lead.group && nutrient !== lead);
  const anyPartial = macros.some((nutrient) => isPartial(nutrient, summary));
  return (
    <section aria-label={GROUPS.macro} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="sr-only">{lead.name}</span>
          {lead.total === null ? (
            <span className="text-2xl text-muted">{lead.name} verisi yok</span>
          ) : (
            <>
              {isPartial(lead, summary) && <span className="text-muted">en az</span>}
              <strong className="text-6xl leading-none font-extrabold tracking-tighter">{formatNumber(lead.total)}</strong>
              <span className="text-xl font-semibold">{lead.unit}</span>
            </>
          )}
          {lead.target && (
            <span className="text-muted">
              {targetText(lead)}
              {lead.target_percent !== null && `, ${formatPercent(lead.target_percent)}`}
            </span>
          )}
          {lead.status && <StatusText status={lead.status} />}
        </p>
        <Bar nutrient={lead} />
      </div>
      <dl className="flex flex-wrap gap-3">
        {macros.map((nutrient) => (
          <div key={nutrient.key} className="flex flex-1 flex-col gap-1 whitespace-nowrap">
            <dt className="text-sm text-muted [font-stretch:80%]">{nutrient.name}</dt>
            <dd className="flex flex-col gap-1.5 leading-tight">
              {/* "en az" kendi satırında: dar sütunda birimi alt satıra düşürmez, sayılar da aynı hizada kalır. */}
              <span className="flex flex-col text-lg font-bold [font-stretch:88%]">
                {anyPartial && (
                  <span className="min-h-5 text-sm font-normal text-muted">{isPartial(nutrient, summary) && "en az "}</span>
                )}
                {nutrient.total === null ? (
                  <span className="text-base font-normal text-muted">veri yok</span>
                ) : (
                  <span>{formatAmount(nutrient.total, nutrient.unit)}</span>
                )}
              </span>
              <Bar nutrient={nutrient} />
              {nutrient.status && (
                <span className="text-sm">
                  <StatusText status={nutrient.status} />
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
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
