import type { NewDrink, NutrientSummary, Summary } from "../api.ts";
import { formatAmount, formatLitres, percentOf } from "../format.ts";
import { PlusIcon } from "../icons.tsx";
import { fit } from "../scene.tsx";
import { cardClass } from "../ui.tsx";
import { Glass } from "./glass.tsx";
import { filledRows } from "./glass-rows.ts";

type Props = {
  water: NonNullable<Summary["water"]>;
  /** Günün su satırı: toplamı ve hedefi. */
  nutrient: NutrientSummary;
  /** Yanıtı geciken dokunuşlar. */
  waiting: NewDrink[];
  /** Düğmenin üstünde yazan miktar. */
  onAdd: (amount_ml: number) => void;
  onOpen: () => void;
};

/**
 * Su kartı: bardak, içilen su ve hedefi, tek dokunuşla ekleme. Düğmenin dışındaki her yer su penceresini açar; iki
 * düğme iç içe değildir, ilkinin dokunma alanı kartın bütününe yayılır, ikincisi onun üstünde durur.
 */
export function WaterCard({ water: { next_amount_ml }, nutrient, waiting, onAdd, onOpen }: Props) {
  const amount = formatLitres(nutrient.total ?? 0);
  return (
    <section
      aria-label="Su"
      className={`${cardClass} relative flex items-center gap-3.5 py-3.5 pr-3.5 pl-4 max-[375px]:gap-[11px] max-[375px]:pr-[11px] max-[375px]:pl-[13px]`}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className="flex min-w-0 grow items-center gap-3.5 rounded-sm text-left after:absolute after:inset-0 after:rounded-card max-[375px]:gap-[11px]"
      >
        <Glass filled={filledRows(nutrient)} />
        <span className="@container min-w-0 grow">
          <span className="flex flex-wrap items-baseline gap-x-1.5 type-display text-[15px] max-[375px]:text-sm">
            <span className="tabular-nums" style={fit("27px", 0.72, amount.length, 66)}>
              {amount}
            </span>{" "}
            <span className="whitespace-nowrap">litre su</span>
          </span>{" "}
          <span className="mt-1.5 block text-sm leading-tight text-muted">
            {waiting.length > 0 ? waitingText(waiting) : <WaterGoal nutrient={nutrient} />}
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`${formatAmount(next_amount_ml, "ml")} su ekle`}
        onClick={() => onAdd(next_amount_ml)}
        className="relative inline-flex min-h-12 shrink-0 items-center gap-[7px] rounded-control border-[1.5px] border-line bg-paper pr-[15px] pl-3 font-bold whitespace-nowrap"
      >
        <PlusIcon className="size-[17px]" />
        {formatAmount(next_amount_ml, "ml")}
      </button>
    </section>
  );
}

/** "Ekleniyor…"; birden çok dokunuş bekliyorsa kaç tane olduğu: "Ekleniyor: 3 × 250 ml". */
function waitingText(waiting: NewDrink[]): string {
  const [first] = waiting;
  const alike = waiting.every(({ amount_ml }) => amount_ml === first?.amount_ml);
  return waiting.length > 1 && alike ? `Ekleniyor: ${waiting.length} × ${formatAmount(first!.amount_ml, "ml")}` : "Ekleniyor…";
}

/** Suyun hedefe göre durumu. Üst sınır konmuşsa "sınır" der: sınıra varmak tamamlamak değildir. */
export function WaterGoal({ nutrient: { target, target_percent: percent, total, status } }: Pick<Props, "nutrient">) {
  if (!target) return <span className="font-bold text-ember-text">Hedef koy</span>;
  const goal = target.type === "max" ? "sınır" : "hedef";
  const amount = `${formatLitres(target.amount)} litre`;
  if (!total || percent === null) return `günlük ${goal} ${amount}`;
  if (status === "met") return `${amount} ${goal} tamam`;
  if (status === "over") return `${amount} ${goal} aşıldı`;
  return `${amount} ${target.type === "max" ? "sınırın" : "hedefin"} ${percentOf(percent)}`;
}
