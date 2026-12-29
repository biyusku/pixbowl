import type { NutrientSummary, Summary } from "../api.ts";
import { isPartial } from "../attention.ts";
import { formatAmount, formatNumber, percentOf } from "../format.ts";
import { columnName, leadOf, STATUSES } from "../labels.ts";
import scene from "../sahne-aksam.png";
import { fit, MainNumber, reachesSun, SceneFrame } from "../scene.tsx";
import { AtLeast, Mark, StatusText } from "../status.tsx";
import { Bar, Button, ThinBar } from "../ui.tsx";

/** Kartın özetten kullandığı kadarı; tanıtım sayfası örnek bir gün verir. */
type SceneSummary = Pick<Summary, "nutrients" | "entry_count">;

/**
 * Sahne kartı: günün ana cevabı. Kalori, altında hedefini açıklayan tek cümle ve çubuk, sonra dört sade sütunda
 * makrolar. Yüksekliği içeriği kadardır.
 */
export function Scene({ summary, label = "Günün özeti" }: { summary: SceneSummary; label?: string }) {
  const lead = leadOf(summary.nutrients);
  if (!lead) return null;
  const macros = summary.nutrients.filter((nutrient) => nutrient.group === lead.group && nutrient !== lead);
  return (
    <SceneFrame label={label} image={scene} dim={lead.total !== null && reachesSun(lead.total, isPartial(lead, summary))}>
      <div>
        <Energy lead={lead} summary={summary} />
        {lead.target && (
          <p className="mt-[5px] flex flex-wrap items-center gap-x-2.5 text-[15px] leading-snug">
            <span>{targetSentence(lead)}</span>
            {lead.status && <StatusText status={lead.status} tone="night" />}
          </p>
        )}
      </div>
      {lead.target && (
        <div className="mt-[22px]">
          <Bar nutrient={lead} tone="night" />
        </div>
      )}
      <dl className={`grid grid-cols-4 gap-2.5 @min-[340px]:gap-3.5 ${lead.target ? "mt-[13px]" : "mt-7"}`}>
        {macros.map((nutrient) => (
          <Macro key={nutrient.key} nutrient={nutrient} partial={isPartial(nutrient, summary)} />
        ))}
      </dl>
    </SceneFrame>
  );
}

/** "2.400 kcal hedefin %83’ü". Değeri bilinmeyen besinde yalnızca hedef: "Hedef 2.400 kcal". */
function targetSentence({ target, target_percent: percent, unit }: NutrientSummary) {
  if (!target) return null;
  const amount = formatAmount(target.amount, unit);
  const isLimit = target.type === "max";
  if (percent === null) return `${isLimit ? "Sınır" : "Hedef"} ${amount}`;
  return `${amount} ${isLimit ? "sınırın" : "hedefin"} ${percentOf(percent)}`;
}

/**
 * Kaydı olmayan gün: boş ekran bir davettir. Ne olduğunu söyler, sıfır göstermez, eklemeye götürür. Aynı sahne
 * kartında durur ve dolu günün kartından büyük değildir.
 */
export function EmptyScene({ onAdd, drank }: { onAdd: () => void; /** Yalnızca su yazılmış: "kayıt yok" doğru olmaz. */ drank: boolean }) {
  return (
    <SceneFrame label="Günün özeti" image={scene}>
      <div className="mb-5">
        <p className="type-display text-section">{drank ? "Bu günde yemek kaydı yok." : "Bu günde kayıt yok."}</p>
        <p className="mt-2 max-w-[calc(70cqw-18px)] text-[15px] leading-snug">Yediğini eklediğinde kalori, makrolar ve eksik kalan besinler burada görünür.</p>
      </div>
      <Button onClick={onAdd}>İlk kaydı ekle</Button>
    </SceneFrame>
  );
}

function Energy({ lead, summary }: { lead: NutrientSummary; summary: SceneSummary }) {
  if (lead.total === null) {
    return <p className="type-display text-section">{lead.name} verisi yok</p>;
  }
  return <MainNumber name={lead.name} value={lead.total} unit={lead.unit} partial={isPartial(lead, summary)} />;
}

const STATUS_TEXT: Record<NonNullable<NutrientSummary["status"]>, string> = {
  low: "text-night-low",
  met: "text-night-met",
  over: "text-night-over",
  neutral: "text-on-night-muted",
};

/** Makro sütunu: ad, değer, hedefi varsa ince çubuk. Durum adın renginde ve yanındaki işarette; ekran okuyucu yazıyla duyar. */
function Macro({ nutrient, partial }: { nutrient: NutrientSummary; partial: boolean }) {
  const { total, unit, status, name } = nutrient;
  const short = columnName(nutrient);
  const number = total === null ? null : formatNumber(total);
  return (
    <div className="min-w-0 @container">
      <dt className={`flex items-center gap-1 text-[13px] leading-tight ${STATUS_TEXT[status ?? "neutral"]}`}>
        {short === name ? (
          name
        ) : (
          <>
            <span aria-hidden>{short}</span>
            <span className="sr-only">{name}</span>
          </>
        )}
        {status && <Mark status={status} tone="night" />}
      </dt>
      <dd className="mt-[3px] h-[21px] leading-[21px] whitespace-nowrap">
        {number === null ? (
          <span className="text-[13px]">verisi yok</span>
        ) : (
          <span className="type-strong tabular-nums" style={fit("17px", 0.66, number.length + (partial ? 2.4 : 1.6))}>
            {partial && <AtLeast />}
            {number} {unit}
          </span>
        )}
        {status && STATUSES[status] && <span className="sr-only"> {STATUSES[status]}</span>}
      </dd>
      {nutrient.target && total !== null && (
        <dd className="mt-1.5">
          <ThinBar {...nutrient} />
        </dd>
      )}
    </div>
  );
}
