import type { NutrientTarget, TargetList } from "../api.ts";
import { formatAmount, formatNumber } from "../format.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { columnName, leadOf, TARGET_TYPES, targetTypeText } from "../labels.ts";
import image from "../sahne-safak.png";
import { fit, MainNumber, reachesSun, SceneFrame } from "../scene.tsx";
import { TARGET_TYPE_MEANINGS } from "../../server/services/status.ts";

type Props = { targets: TargetList["targets"]; onOpen: (item: NutrientTarget) => void };

const chevron = <ChevronRightIcon className="size-[13px] stroke-3" />;

/** Sahne kartı: günlük kalori hedefi ve dört makronunki. Beşi de düğmedir, kendi hedef penceresini açar. */
export function TargetScene({ targets, onOpen }: Props) {
  const lead = leadOf(targets);
  if (!lead) return null;
  const macros = targets.filter((item) => item.group === lead.group && item !== lead);
  return (
    <SceneFrame label="Günlük hedefler" image={image} dim={lead.target !== null && reachesSun(lead.target.amount)}>
      <button type="button" aria-haspopup="dialog" onClick={() => onOpen(lead)} className="block max-w-full rounded-control text-left">
        {lead.target ? (
          <>
            <MainNumber name={`${lead.name} hedefi`} value={lead.target.amount} unit={lead.unit}>
              <span className="mb-[3px] self-end">{chevron}</span>
            </MainNumber>
            <span className="mt-[5px] block text-[15px] leading-snug">{meaningOf(lead)}</span>
          </>
        ) : (
          <>
            <span className="block type-display text-section">{lead.name} hedefi yok</span>
            <span className="mt-2 flex min-h-6 items-center gap-1 text-[15px] font-semibold">Hedef koy {chevron}</span>
          </>
        )}
      </button>
      <ul className="mt-[18px] grid grid-cols-4 gap-2.5 @min-[340px]:gap-3.5">
        {macros.map((item) => (
          <li key={item.key} className="min-w-0 @container">
            <Macro item={item} onOpen={() => onOpen(item)} />
          </li>
        ))}
      </ul>
    </SceneFrame>
  );
}

/** "2.160 ile 2.640 arası tamam sayılır". Aralığı olmayan türde türün kendisi ve anlamı. */
function meaningOf({ target, met_amounts: range }: NutrientTarget) {
  if (range) return `${formatNumber(range.from)} ile ${formatNumber(range.to)} arası tamam sayılır`;
  return target && `${TARGET_TYPES[target.type]}: ${TARGET_TYPE_MEANINGS[target.type]}`;
}

function Macro({ item, onOpen }: { item: NutrientTarget; onOpen: () => void }) {
  const { name, unit, target } = item;
  const short = columnName(item);
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className="-my-2 block w-full rounded-control py-2 text-left leading-tight">
      <span className="flex items-center gap-1 text-[13px] text-on-night-muted">
        <span aria-hidden={short !== name || undefined}>{short}</span>
        {short !== name && <span className="sr-only">{name}</span>}
        {chevron}
      </span>
      {target ? (
        <>
          <span className="mt-[3px] block h-[21px] type-strong leading-[21px] whitespace-nowrap tabular-nums" style={fit("17px", 0.66, formatNumber(target.amount).length + 1.6)}>
            {formatAmount(target.amount, unit)}
          </span>
          <span className="mt-0.5 block text-[13px] text-on-night-muted">{targetTypeText(target.type)}</span>
        </>
      ) : (
        <span className="mt-[3px] block h-[38px] text-[13px] leading-[18px] font-semibold">Hedef koy</span>
      )}
    </button>
  );
}
