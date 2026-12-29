import { useId, useState } from "react";
import { isWater } from "../../server/services/water-nutrient.ts";
import type { NutrientSummary, Summary } from "../api.ts";
import { attentionOf, isPartial, nothingText, restText } from "../attention.ts";
import { Cell, CellLegend, cellName, cellState } from "../cell.tsx";
import { formatAmount, formatNumber, formatPercent, percentOf, WEEK_DAYS } from "../format.ts";
import { Groups } from "../groups.tsx";
import { shortName, STATUSES } from "../labels.ts";
import { AtLeastNote, NutrientList } from "../nutrient-list.tsx";
import { fit } from "../scene.tsx";
import { AtLeast, Mark, STATUS_TEXT } from "../status.tsx";
import { noteClass } from "../ui.tsx";
import { changedText, daysOf, targetChanged, waterDays, type Week, type WeekDay } from "./use-week.ts";

const GRID = "grid grid-cols-[minmax(0,1fr)_repeat(7,24px)_60px] items-center max-[375px]:grid-cols-[minmax(0,1fr)_repeat(7,22px)_57px]";

/**
 * Haftanın besinleri: besin başına bir satır, gün başına bir hücre, sağda ortalamanın yüzdesi. Kapalıyken yalnızca
 * haftalık ortalaması aşılan ya da eksik kalanlar; sahne kartında makro olmadığı için kalori ve makrolar da girer.
 */
export function WeekNutrients({ week }: { week: Week }) {
  const { summary } = week;
  const targeted = summary.nutrients.filter(({ target }) => target);
  const untargeted = summary.nutrients.filter(({ target }) => !target);
  const attention = attentionOf(targeted);

  const partialIn = (nutrients: NutrientSummary[], withDays: boolean) =>
    nutrients.some((nutrient) => isPartial(nutrient, summary) || (withDays && daysOf(nutrient, week.series).some(({ entry_count, value }) => isPartial(value, { entry_count }))));

  return (
    <NutrientList
      heading={targeted.length > 0 ? "Dikkat çekenler" : "Besinler"}
      more={restText([], targeted)}
      padding="px-3 pb-1 max-[375px]:px-2.5"
      below={(open) => (
        <div className="mt-2.5 flex flex-col gap-2">
          {targeted.length > 0 && (open || attention.length > 0) && <CellLegend />}
          <AverageNote week={week} withWater={(open ? summary.nutrients : attention).some(isWater)} />
          {partialIn(open ? summary.nutrients : [summary.nutrients[0]!, ...attention], targeted.length > 0) && <AtLeastNote />}
        </div>
      )}
    >
      {(open) => {
        if (!open && attention.length === 0) return targeted.length > 0 && <p className="py-3">{nothingText(targeted, false)}</p>;
        const row = (nutrient: NutrientSummary) => <HeatRow key={nutrient.key} nutrient={nutrient} days={daysOf(nutrient, week.series)} summary={summary} />;
        return (
          <>
            {targeted.length > 0 && <DayHeader />}
            {open ? (
              <div>
                <Groups items={targeted}>{row}</Groups>
                <Untargeted nutrients={untargeted} week={week} />
              </div>
            ) : (
              <ul className="divide-y divide-line">{attention.map(row)}</ul>
            )}
          </>
        );
      }}
    </NutrientList>
  );
}

/** Gün adları; kaydırırken üstte kalır. Ekran okuyucu her satırda günlerin adını zaten duyar. */
const DayHeader = () => (
  <div aria-hidden data-day-header className={`${GRID} sticky top-0 z-1 min-h-[38px] rounded-t-card border-b border-line bg-card text-center text-[13px] text-muted`}>
    <span />
    {WEEK_DAYS.map(({ short }) => (
      <span key={short}>{short}</span>
    ))}
    <span className="text-right">Ort.</span>
  </div>
);

type HeatRowProps = { nutrient: NutrientSummary; days: WeekDay[]; summary: Summary };

/**
 * Satırın tamamı bir düğmedir, hücreler değil. Ekran okuyucu adında ortalamayı ve durumunu, açıklamasında günlerin
 * halini duyar; açılınca her günün değeri yazar.
 */
function HeatRow({ nutrient, days, summary }: HeatRowProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const states = days.map(({ logged, value }) => cellState(logged, value));
  const spokenDays = states.flatMap((state, index) => (state === "none" ? [] : [`${WEEK_DAYS[index]!.name} ${cellName(state)}`]));
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? `${id}-gunler` : undefined}
        aria-label={`${nutrient.name}, ${averageText(nutrient, summary)}`}
        aria-describedby={`${id}-haller`}
        onClick={() => setOpen(!open)}
        // Klavyeyle gezinirken satır, üstte duran gün adlarının altında kalmasın.
        className={`${GRID} min-h-12 w-full scroll-mt-14 rounded-sm text-left`}
      >
        <span className="pr-1.5 text-[15px] leading-[1.15] font-semibold break-words max-[375px]:text-sm">{shortName(nutrient)}</span>
        {states.map((state, index) => (
          <Cell key={index} state={state} />
        ))}
        <Average nutrient={nutrient} partial={isPartial(nutrient, summary)} />
      </button>
      <span id={`${id}-haller`} hidden>
        {spokenDays.join(", ")}
      </span>
      {open && <Details id={`${id}-gunler`} nutrient={nutrient} days={days} partial={isPartial(nutrient, summary)} />}
    </li>
  );
}

/** "haftalık ortalama hedefin en az %19’u, eksik". */
function averageText(nutrient: NutrientSummary, summary: Summary): string {
  const { target, target_percent: percent, status } = nutrient;
  if (percent === null) return "verisi yok";
  const text = `haftalık ortalama ${target?.type === "max" ? "sınırın" : "hedefin"} ${isPartial(nutrient, summary) ? "en az " : ""}${percentOf(percent)}`;
  return status && STATUSES[status] ? `${text}, ${STATUSES[status]}` : text;
}

function Average({ nutrient: { target_percent: percent, status }, partial }: { nutrient: NutrientSummary; partial: boolean }) {
  if (percent === null || !status) return <span className="text-right text-[13px] leading-tight text-muted">verisi yok</span>;
  const marked = status === "low" || status === "over";
  const text = formatPercent(percent);
  return (
    <span className={`@container type-strong whitespace-nowrap tabular-nums ${marked ? STATUS_TEXT[status] : "text-ink"}`}>
      {/* Dört haneli yüzde ve ≥ sütuna sığsın diye yazı küçülür, taşmaz. */}
      <span className="flex items-center justify-end gap-[3px] [&>svg]:size-[9px]" style={fit("15px", 0.7, text.length + (partial ? 1 : 0), marked ? 12 : 0)}>
        {marked && <Mark status={status} />}
        <span>
          {partial && <AtLeast />}
          {text}
        </span>
      </span>
    </span>
  );
}

type DetailsProps = { id: string; nutrient: NutrientSummary; days: WeekDay[]; partial: boolean };

/** Açılan satır: günlük ortalama ve hedef, altında bir şey yazılmış her günün değeri. Hedef değiştiyse günün kendi hedefi de yazar. */
function Details({ id, nutrient, days, partial }: DetailsProps) {
  const { unit, target, daily_average: average } = nutrient;
  const changed = targetChanged(nutrient, days);
  return (
    <div id={id} className="pt-0.5 pb-3.5 text-[14.5px]">
      <dl className="grid gap-[7px]">
        <Line name="Günlük ortalama" value={average} unit={unit} target={target} partial={partial} />
        {days.map(({ date, entry_count, logged, value }, index) =>
          !logged ? null : (
            <Line
              key={date}
              name={WEEK_DAYS[index]!.name}
              value={value.total}
              unit={unit}
              target={changed ? value.target : null}
              partial={isPartial(value, { entry_count })}
              state={value.status ? STATUSES[value.status] : null}
            />
          ),
        )}
      </dl>
      {changed && <p className="mt-2.5 text-[13.5px] leading-snug text-muted">{changedText(nutrient)}</p>}
    </div>
  );
}

type LineProps = { name: string; value: number | null; unit: string; target: NutrientSummary["target"]; partial: boolean; state?: string | null };

function Line({ name, value, unit, target, partial, state }: LineProps) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{name}</dt>
      <dd className="text-right font-bold tabular-nums">
        {value === null ? (
          <span className="font-medium text-muted">verisi yok</span>
        ) : (
          <>
            {partial && <AtLeast />}
            {target === null ? (
              formatAmount(value, unit)
            ) : (
              <>
                {formatNumber(value)}
                <span aria-hidden> / </span>
                <span className="sr-only">, {target.type === "max" ? "sınır" : "hedef"} </span>
                {formatAmount(target.amount, unit)}
              </>
            )}
          </>
        )}
        {state && <span className="sr-only">, {state}</span>}
      </dd>
    </div>
  );
}

/** Karşılaştırılacak hedefi olmayan besinler: günlük ortalamaları, durumsuz. */
function Untargeted({ nutrients, week: { summary, series } }: { nutrients: NutrientSummary[]; week: Week }) {
  if (nutrients.length === 0) return null;
  return (
    <section aria-labelledby="hedefi-olmayanlar" className="not-first:border-t not-first:border-line">
      <h3 id="hedefi-olmayanlar" className="pt-[18px] pb-1.5 text-[15px] type-strong">
        Hedefi olmayanlar
      </h3>
      <ul className="divide-y divide-line">
        {nutrients.map((nutrient) => (
          <li key={nutrient.key} className="py-2.5">
            <div className="flex min-h-6 items-center justify-between gap-3">
              <span className="min-w-0 leading-tight font-semibold break-words">{nutrient.name}</span>
              {nutrient.daily_average === null ? (
                <span className="text-sm whitespace-nowrap text-muted">verisi yok</span>
              ) : (
                <span className="text-[15px] type-strong whitespace-nowrap tabular-nums">
                  {isPartial(nutrient, summary) && <AtLeast />}
                  {formatAmount(nutrient.daily_average, nutrient.unit)}
                </span>
              )}
            </div>
            {targetChanged(nutrient, daysOf(nutrient, series)) && <p className="mt-0.5 text-[13.5px] text-muted">Hedefi hafta içinde kaldırıldı.</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * "Bugün dahil 5 günün ortalaması; kalorinin %31’i tahmin." Ortalama kayıtlı gün sayısına bölünür; bugün bitmemiştir.
 * Su kendi günlerine bölünür: günleri yemeğinkilerden farklıysa ve satırı görünüyorsa bu da yazar.
 */
function AverageNote({ week, withWater }: { week: Week; withWater: boolean }) {
  const { meta, summary, series } = week;
  const estimated = summary.low_confidence_energy.percent;
  const water = waterDays(week).map(({ date }) => date);
  const food = series.days.filter(({ entry_count }) => entry_count > 0).map(({ date }) => date);
  // Yalnızca su yazılmış haftada ortalaması olan tek besin odur.
  const days = food.length > 0 ? food : water;
  const differs = days !== water && water.length > 0 && water.join() !== food.join();
  return (
    <p className={noteClass}>
      {days.includes(meta.today) && "Bugün dahil "}
      {days.length} günün ortalaması
      {estimated !== null && estimated > 0 && `; kalorinin ${percentOf(estimated)} tahmin`}.
      {withWater && differs && ` Su, yazıldığı ${water.length} günün ortalaması.`}
    </p>
  );
}
