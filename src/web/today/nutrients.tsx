import { withoutWater } from "../../server/services/water-nutrient.ts";
import type { NutrientSummary, Summary } from "../api.ts";
import { attentionOf, isPartial, nothingText, percentOrZero, restText } from "../attention.ts";
import { formatAmount, formatNumber, formatPercent } from "../format.ts";
import { Groups } from "../groups.tsx";
import { shortName, STATUSES } from "../labels.ts";
import { AtLeastNote, NutrientList } from "../nutrient-list.tsx";
import { AtLeast, Mark, STATUS_TEXT } from "../status.tsx";
import { Bar } from "../ui.tsx";

/** Kapalı listede en çok bu kadar besin görünür; gerisi "Tüm besinler"in arkasındadır. */
const SHOWN = 4;

/** Günün besinleri. Kapalıyken dikkat isteyen en çok dört besin; makrolar sahne kartında, su kendi kartında olduğu için girmez. */
export function Nutrients({ summary: whole }: { summary: Summary }) {
  const summary = { ...whole, nutrients: withoutWater(whole.nutrients) };
  const macros = summary.nutrients.filter(({ group }) => group === "macro");
  const rest = summary.nutrients.filter(({ group }) => group !== "macro");
  const targeted = rest.filter(({ target }) => target);
  const attention = attentionOf(rest);
  const shown = attention.slice(0, SHOWN);

  return (
    <NutrientList
      heading={targeted.length > 0 ? "Dikkat çekenler" : "Besinler"}
      more={restText(attention.slice(SHOWN), targeted)}
      below={(open) =>
        // Sahne kartındaki makroların işareti de sayılır.
        (open ? summary.nutrients : [...macros, ...shown]).some((nutrient) => isPartial(nutrient, summary)) && (
          <div className="mt-[9px]">
            <AtLeastNote />
          </div>
        )
      }
    >
      {(open) => {
        if (open) return <AllRows summary={summary} />;
        if (shown.length === 0) return targeted.length > 0 && <p className="py-3">{nothingText(targeted, true)}</p>;
        return (
          <ul className="divide-y divide-line">
            {shown.map((nutrient) => (
              <AttentionRow key={nutrient.key} nutrient={nutrient} partial={isPartial(nutrient, summary)} />
            ))}
          </ul>
        );
      }}
    </NutrientList>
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

/** Bütün besinler, gruplarıyla: ad, miktar ve hedefi, yüzde. Çubuk yoktur; verisi olmayan besin 0 değil "verisi yok" der. */
function AllRows({ summary }: { summary: Summary }) {
  return (
    <Groups items={summary.nutrients}>
      {(nutrient) => (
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
      )}
    </Groups>
  );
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
