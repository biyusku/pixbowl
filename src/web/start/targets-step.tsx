import { useState } from "react";
import type { NewTarget, NutrientTarget, ProfileAnswer, TargetList } from "../api.ts";
import { writeTargets } from "../api.ts";
import { GeneralProblems, problemsOf } from "../form.tsx";
import { formatAmount } from "../format.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { targetTypeText } from "../labels.ts";
import { FIRST_DAY } from "../targets/effect.ts";
import { TargetScene } from "../targets/scene.tsx";
import { FIRST_TYPES, FOR_HEALTHY_ADULTS, KEEPS_WEIGHT } from "../targets/suggested.ts";
import { cardClass, noteClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { StepButton, StepPage } from "./step.tsx";

export type Suggested = ProfileAnswer & { [Key in "suggestion" | "reference_values" | "basis"]: NonNullable<ProfileAnswer[Key]> };

const PURPOSE = { lose: "günde, kilo vermek için", maintain: "günde, kilonu korumak için", gain: "günde, kilo almak için" };
/** Kapalı listede görünenler: eksik kalması en sık olanlar. */
const SHOWN = ["iron", "calcium", "vitamin_d"];

/** Hesaplanan bütün hedefler. Ekrandaki her sayı yazılacak olanın kendisidir; hepsi tek işlemle, geçmiş günler için de geçerli yazılır. */
export function TargetsStep({ answer, nutrients, onBack, onWritten }: { answer: Suggested; nutrients: TargetList["targets"]; onBack: () => void; onWritten: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const targets = targetsOf(answer);
  const { submit, busy, error } = useSubmit(async (changes: NewTarget[], key) => {
    await writeTargets(changes, key);
    await onWritten();
  });
  const items = nutrients.flatMap((nutrient): NutrientTarget[] => {
    const target = targets.find(({ nutrient_key }) => nutrient_key === nutrient.key);
    return target?.amount ? [{ ...nutrient, target: { ...target, amount: target.amount }, met_amounts: null }] : [];
  });
  const rows = items.filter(({ group }) => group !== "macro");
  const hidden = rows.filter(({ key }) => !SHOWN.includes(key));

  return (
    <StepPage
      title="Hedeflerin hazır"
      onBack={onBack}
      actions={
        <>
          <GeneralProblems problems={problemsOf(error, [], nutrients).general} />
          <StepButton type="button" disabled={busy} onClick={() => submit(targets, (content) => content)}>
            Bunlarla başla
          </StepButton>
        </>
      }
    >
      <TargetScene targets={items} note={PURPOSE[answer.basis.goal]} />
      <div className={`${cardClass} mt-3.5 px-4`}>
        <ul className="divide-y divide-line">
          {SHOWN.flatMap((key) => rows.filter((item) => item.key === key)).map((item) => (
            <Row key={item.key} item={item} />
          ))}
        </ul>
        <button type="button" aria-expanded={open} aria-controls="oteki-hedefler" onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-line text-left font-semibold">
          Öteki {hidden.length} hedef
          <span className={open ? "rotate-90" : ""}>
            <ChevronRightIcon />
          </span>
        </button>
        <ul id="oteki-hedefler" hidden={!open} className="divide-y divide-line border-t border-line">
          {hidden.map((item) => (
            <Row key={item.key} item={item} />
          ))}
        </ul>
      </div>
      <p className={`${noteClass} mt-2.5`}>
        {answer.basis.goal !== answer.profile.goal && `${KEEPS_WEIGHT} `}
        {FOR_HEALTHY_ADULTS} Hepsini Hedefler’den değiştirebilirsin.
      </p>
    </StepPage>
  );
}

/** Kalori ve makrolar hesaptan, ötekiler resmî değerlerden. Sıfır çıkan makro (çok uç bir beden) hedef olamaz, yazılmaz. */
function targetsOf({ suggestion, reference_values }: Suggested): NewTarget[] {
  const main = (Object.keys(FIRST_TYPES) as (keyof typeof FIRST_TYPES)[]).map((key) => ({ nutrient_key: key, amount: suggestion[key], type: FIRST_TYPES[key] }));
  return [...main, ...reference_values].filter(({ amount }) => amount > 0).map((target) => ({ ...target, valid_from: FIRST_DAY }));
}

const Row = ({ item: { name, unit, target } }: { item: NutrientTarget }) =>
  target && (
    <li className="flex min-h-12 flex-wrap items-center gap-x-2 py-1.5">
      <span className="mr-auto min-w-0 leading-tight font-semibold break-words">{name}</span>
      <span className="ml-auto flex items-center gap-2">
        <span className="text-sm text-muted">{targetTypeText(target.type)}</span>
        <span className="type-strong tabular-nums">{formatAmount(target.amount, unit)}</span>
      </span>
    </li>
  );
