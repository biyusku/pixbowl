import type { NutrientSummary, Summary } from "../api.ts";
import { isPartial } from "../attention.ts";
import { formatAmount, formatDay, percentOf, WEEK_DAYS } from "../format.ts";
import { leadOf, STATUSES } from "../labels.ts";
import { Link } from "../router.tsx";
import image from "../sahne-gece.png";
import { MainNumber, reachesSun, SceneFrame } from "../scene.tsx";
import { StatusText } from "../status.tsx";
import { FILLS, POINTED_TOP } from "../ui.tsx";
import { columnsOf } from "./columns.ts";
import { daysOf, targetChanged, type Week, type WeekDay } from "./use-week.ts";

/**
 * Sahne kartı: günlük ortalama kalori, hedefin yüzdesi ve yedi gün. Kaydı olmayan haftada ortalama yoktur, sıfır da
 * yazılmaz; günler yine durur ki oradan bir güne gidilebilsin.
 */
export function WeekScene({ week: { meta, summary, series } }: { week: Week }) {
  const lead = leadOf(summary.nutrients);
  if (!lead) return null;
  const days = daysOf(lead, series);
  const average = lead.daily_average;
  const partial = isPartial(lead, summary);
  return (
    <SceneFrame label="Haftanın özeti" image={image} dim={average !== null && reachesSun(average, partial)}>
      {summary.entry_count === 0 ? (
        <>
          <p className="type-display text-section">{summary.date_from > meta.today ? "Bu hafta henüz gelmedi." : "Bu haftada kayıt yok."}</p>
          <p className="mt-2 max-w-[calc(70cqw-18px)] text-[15px] leading-snug">Kayıt eklendikçe günlük ortalama ve aksayan besinler burada görünür.</p>
        </>
      ) : average === null ? (
        <p className="type-display text-section">{lead.name} verisi yok</p>
      ) : (
        <>
          <MainNumber name={lead.name} value={average} unit={lead.unit} partial={partial} />
          <p className="mt-[5px] flex flex-wrap items-center gap-x-2.5 text-[15px] leading-snug">
            <span>{averageSentence(lead)}</span>
            {(lead.status === "low" || lead.status === "over") && <StatusText status={lead.status} tone="night" />}
          </p>
        </>
      )}
      {targetChanged(lead, days) && <p className="mt-1.5 text-[13.5px] leading-snug">{changedText(lead)}</p>}
      <DayColumns days={days} lead={lead} today={meta.today} summary={summary} />
    </SceneFrame>
  );
}

/** "günlük ortalama, hedefin %92’si". */
function averageSentence({ target, target_percent: percent }: NutrientSummary) {
  if (!target || percent === null) return "günlük ortalama, hedef yok";
  return `günlük ortalama, ${target.type === "max" ? "sınırın" : "hedefin"} ${percentOf(percent)}`;
}

/** Günler ile ortalamanın neden farklı hedefe baktığı; yalnızca hafta içinde hedef değiştiyse yazılır. */
export const changedText = ({ target }: Pick<NutrientSummary, "target">) =>
  target
    ? "Hedef hafta içinde değişti: her gün kendi hedefine, ortalama son hedefe göre."
    : "Hedef hafta içinde kaldırıldı: günler kendi hedefine göre, ortalamanın hedefi yok.";

type DayColumnsProps = { days: WeekDay[]; lead: NutrientSummary; today: string; summary: Summary };

/** Pazartesiden pazara yedi sütun; her biri o günün sayfasına götürür. Tamam sayılan aralık arkada bir banttır. */
function DayColumns({ days, lead, today, summary }: DayColumnsProps) {
  const { bars, band, line } = columnsOf(days.map(({ value }) => value), lead);
  const isEmpty = summary.entry_count === 0;
  return (
    <div className="relative mt-[19px]">
      {!isEmpty && (
        <div aria-hidden className="absolute inset-x-0 top-0 h-[92px]">
          {band && <div data-band className="absolute inset-x-0 bg-night-track" style={{ bottom: `${band.from}%`, height: `${band.to - band.from}%` }} />}
          {line !== null && <div data-line className="absolute inset-x-0 h-0.5 bg-night-band" style={{ bottom: `${line}%` }} />}
        </div>
      )}
      <ul className="relative grid grid-cols-7">
        {days.map((day, index) => (
          <li key={day.date}>
            <Link
              href={day.date === today ? "/" : `/?gun=${day.date}`}
              aria-label={`${formatDay(day.date, today)}: ${dayText(day, lead)}`}
              aria-current={day.date === today ? "date" : undefined}
              className="group flex min-h-12 flex-col items-center rounded-control pb-0.5 text-[13px] leading-none text-on-night-muted aria-[current=date]:font-bold aria-[current=date]:text-on-night"
            >
              <span aria-hidden className={`flex items-end ${isEmpty ? "h-6" : "h-[92px]"}`}>
                <Column {...bars[index]!} day={day} />
              </span>
              <span aria-hidden className="mt-2 border-b-2 border-transparent pb-1 group-aria-[current=date]:border-on-night">
                {WEEK_DAYS[index]!.short}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kaydı olmayan gün kısa bir çizgi, kaydı olup kalorisi bilinmeyen gün kesik çerçeveli kutudur; ikisi de sıfır gibi durmaz. */
function Column({ height, overflow, day: { entry_count, value } }: { height: number | null; overflow: boolean; day: WeekDay }) {
  if (entry_count === 0) return <span data-column="kayıt yok" className="h-0.5 w-5 bg-on-night-muted/60" />;
  if (height === null) return <span data-column="verisi yok" className="h-3.5 w-5 rounded-t-[5px] border-[1.5px] border-dashed border-on-night-muted" />;
  return (
    <span
      data-column={overflow ? "taşıyor" : "içinde"}
      className={`min-h-[3px] w-5 ${FILLS.night[value.status ?? "neutral"]} ${overflow ? POINTED_TOP : "rounded-t-[5px]"}`}
      style={{ height: `${height}%` }}
    />
  );
}

/** Ekran okuyucuya günün kalorisi: "2.310 kcal, hedefin %96’sı, tamam". */
function dayText({ entry_count, value }: WeekDay, { unit }: NutrientSummary): string {
  if (entry_count === 0) return "kayıt yok";
  if (value.total === null) return "kalori verisi yok";
  const parts = [`${isPartial(value, { entry_count }) ? "en az " : ""}${formatAmount(value.total, unit)}`];
  if (value.target && value.target_percent !== null) parts.push(`${value.target.type === "max" ? "sınırın" : "hedefin"} ${percentOf(value.target_percent)}`);
  if (value.status && STATUSES[value.status]) parts.push(STATUSES[value.status]!);
  return parts.join(", ");
}
