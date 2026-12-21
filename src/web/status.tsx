import type { NutrientSummary } from "./api.ts";
import { STATUSES } from "./labels.ts";

export type Status = NonNullable<NutrientSummary["status"]>;

/** Durumun yazı rengi, kart ve sayfa zemininde. */
export const STATUS_TEXT: Record<Status, string> = { low: "text-low", met: "text-met", over: "text-over", neutral: "text-ink" };

const MARKS: Partial<Record<Status, { path: string; day: string; night: string; cell: string }>> = {
  over: { path: "M6 1 11.5 11h-11z", day: "fill-over", night: "fill-night-over", cell: "fill-card" },
  low: { path: "M.5 1h11L6 11z", day: "fill-low", night: "fill-night-low", cell: "fill-card" },
  met: { path: "m1 6.5 1.8-1.8L5 6.9l4.7-5L11.5 3.6 5 10.5z", day: "fill-met", night: "fill-night-met", cell: "fill-card" },
};

/** Durumun renk dışındaki işareti: yukarı üçgen aşıldı, aşağı üçgen eksik, onay tamam. Yanında hep yazısı durur. `cell`: ısı haritasının dolu hücresinde. */
export function Mark({ status, tone = "day" }: { status: Status; tone?: "day" | "night" | "cell" }) {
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
