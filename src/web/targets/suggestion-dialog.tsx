import { type SubmitEvent, useCallback, useId, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { getTargetPast, type NewTarget, type NutrientTarget, type ProfileAnswer, type Target, type TargetList, writeTargets } from "../api.ts";
import { Check, DayField, Dialog, GeneralProblems, problemsOf } from "../form.tsx";
import { formatNumber } from "../format.ts";
import { ChevronDownIcon } from "../icons.tsx";
import { TARGET_TYPES } from "../labels.ts";
import { problemText } from "../messages.ts";
import { Button } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { useSubmit } from "../use-submit.ts";
import { GOAL } from "../../server/services/profile-options.ts";
import { jointEffectTexts, rowText } from "./effect.ts";
import { Effects, HistoryState, startText } from "./target-dialog.tsx";

type Suggestion = NonNullable<ProfileAnswer["suggestion"]>;

/** Türlerin ilk seçimi (docs/parca-4c.md): proteinin altı sorundur, ötekiler yaklaşılacak değerdir. */
const FIRST_TYPES: Record<keyof Suggestion, Target["type"]> = { energy: "around", protein: "min", carbs: "around", fat: "around" };

/** Resmî değerlerin gösterildiği her yerde yazar. */
export const FOR_HEALTHY_ADULTS = "Sağlıklı yetişkinler için resmî günlük değerlerdir; hamilelik ve emzirme için değildir.";

/** "Kilo vermek" seçildiği halde öneri verdirmiyorsa. */
export const KEEPS_WEIGHT = "Boyuna göre kilon düşük olduğu için öneri kilonu korumaya göre hesaplandı.";

type Props = {
  profile: ProfileAnswer["profile"];
  suggestion: Suggestion;
  referenceValues: NonNullable<ProfileAnswer["reference_values"]>;
  basis: NonNullable<ProfileAnswer["basis"]>;
  targets: TargetList["targets"];
  today: string;
  onSaved: (current: TargetList, text: string) => void;
  onClose: () => void;
};

/**
 * Öneri: kalori ve makrolar görülür, istenirse değiştirilir. Bugünkü hedeften farklı olan resmî değerler altındadır ve
 * işaretsiz başlar: kişinin elle koyduğu hedefin üstüne ancak kendisi isterse yazılır. Hepsi tek işlemle hedef olur.
 */
export function SuggestionDialog({ profile, suggestion, referenceValues, basis, targets, today, onSaved, onClose }: Props) {
  const items = targets.filter((item): item is NutrientTarget & { key: keyof Suggestion } => item.key in suggestion);
  const others = referenceValues.flatMap((value) => {
    const item = targets.find(({ key }) => key === value.nutrient_key);
    const same = item?.target?.amount === value.amount && item.target.type === value.type;
    return item && !same ? [{ ...item, value }] : [];
  });
  const [withMain, setWithMain] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const chosenOthers = others.filter(({ key }) => chosen.includes(key));
  const written = [...(withMain ? items : []), ...chosenOthers];
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(items.map(({ key }) => [key, amountText(suggestion[key])])));
  const [types, setTypes] = useState(FIRST_TYPES);
  const [from, setFrom] = useState(today);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const keys = [...items, ...others].map(({ key }) => key).join();
  const { data: past, error: pastError, reload } = useLoaded(useCallback(async () => new Map(await Promise.all(keys.split(",").map(async (key) => [key, await getTargetPast(key)] as const))), [keys]));
  const { submit, busy, error } = useSubmit(async (changes: NewTarget[], key) => {
    const { current } = await writeTargets(changes, key);
    onSaved(current, `${changes.length} hedef yazıldı, ${startText(from, today)}.`);
  });
  const { at: anywhere, general } = problemsOf(error, ["amount", "type", "valid_from"], items);
  /** Servis hatanın listede kaçıncı hedefte olduğunu söyler; o hedefin kutusunda görünür. */
  const at = (index: number) => {
    const found = error?.problems.find(({ position, field }) => position === index + 1 && field !== "valid_from");
    return found && problemText(found);
  };

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = withMain ? ambiguousFields(amounts) : {};
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    // Boş kutu null gitmez: null hedefi kaldırır.
    const main = withMain ? items.map(({ key }) => ({ nutrient_key: key, amount: parseAmount(amounts[key] ?? "") ?? "", type: types[key] })) : [];
    const changes = [...main, ...chosenOthers.map(({ value }) => value)].map((change) => ({ ...change, valid_from: from }) as NewTarget);
    void submit(changes, (content) => content);
  }

  return (
    <Dialog title="Öneri" onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-3.5">
        <GeneralProblems problems={general} />
        <p className="px-1 text-muted">
          Bazal metabolizman günde {formatNumber(basis.basal_energy)} kcal, günlük harcaman {formatNumber(basis.maintenance_energy)} kcal.{" "}
          {basis.goal !== profile.goal
            ? `${KEEPS_WEIGHT} `
            : basis.goal !== "maintain" && `Amacın ${GOAL[basis.goal].name.toLocaleLowerCase("tr")}: ${GOAL[basis.goal].meaning}. `}
          İstersen değerleri değiştir.
        </p>
        {others.length > 0 && <Check label="Kaloriyi ve makroları yaz" checked={withMain} onChange={setWithMain} />}
        <div className="grid grid-cols-2 items-start gap-2.5" hidden={!withMain}>
          {items.map((item, index) => (
            <TargetBox
              key={item.key}
              item={item}
              amount={amounts[item.key] ?? ""}
              type={types[item.key]}
              error={unclear[item.key] ?? at(index)}
              onAmount={(amount) => setAmounts((current) => ({ ...current, [item.key]: amount }))}
              onType={(type) => setTypes((current) => ({ ...current, [item.key]: type }))}
            />
          ))}
        </div>
        {others.length > 0 && (
          <fieldset>
            <legend className="px-1 font-semibold">Yaşına ve cinsiyetine göre resmî değerler</legend>
            <p className="px-1 text-sm text-muted">{FOR_HEALTHY_ADULTS} Bugünkü hedefinden farklı olanlar:</p>
            {others.map(({ key, name, unit, target, value }) => (
              <Check
                key={key}
                label={`${name}, ${rowText(value, unit)}`}
                hint={target ? `Şimdi ${rowText(target, unit)}` : "Şimdi hedefi yok"}
                checked={chosen.includes(key)}
                onChange={(checked) => setChosen((current) => (checked ? [...current, key] : current.filter((other) => other !== key)))}
              />
            ))}
          </fieldset>
        )}
        <DayField label="Başlangıç" value={from} onChange={setFrom} error={anywhere("valid_from")} />
        {past && <Effects texts={jointEffectTexts(from, written.map(({ key, name, unit }) => ({ name, unit, history: past.get(key)! })))} />}
        <Button type="submit" disabled={busy || !past || written.length === 0}>
          Hedef yap
        </Button>
      </form>
      {!past && <HistoryState error={pastError} onRetry={reload} />}
    </Dialog>
  );
}

type TargetBoxProps = {
  item: NutrientTarget;
  amount: string;
  type: Target["type"];
  error: string | undefined;
  onAmount: (amount: string) => void;
  onType: (type: Target["type"]) => void;
};

/** Önerilen bir hedefin kutusu: adı, miktarı, altında türü. */
function TargetBox({ item: { name, unit }, amount, type, error, onAmount, onType }: TargetBoxProps) {
  const id = useId();
  const ring = "outline-offset-2 has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid";
  return (
    <div className={`rounded-field border-[1.5px] bg-card ${error ? "border-over" : "border-line"}`}>
      <label className={`block cursor-text rounded-field px-3.5 pt-3 pb-1 ${ring}`}>
        <span className="block text-sm leading-snug text-muted">{name}</span>
        <span className="mt-1 flex items-baseline gap-1.5">
          <input
            autoComplete="off"
            inputMode="decimal"
            aria-label={`${name}, ${unit}`}
            value={amount}
            onChange={(event) => onAmount(event.target.value)}
            aria-invalid={error !== undefined}
            aria-describedby={error ? id : undefined}
            className="field-sizing-content min-w-[2ch] max-w-full shrink bg-transparent type-display text-[26px] tabular-nums focus-visible:outline-none"
          />
          <span className="text-lg">{unit}</span>
        </span>
      </label>
      <div className={`relative rounded-field ${ring}`}>
        <select
          aria-label={`${name} hedefinin türü`}
          value={type}
          onChange={(event) => onType(event.target.value as Target["type"])}
          className="min-h-12 w-full cursor-pointer appearance-none rounded-field bg-transparent pr-10 pl-3.5 text-sm font-semibold text-muted focus-visible:outline-none"
        >
          {Object.entries(TARGET_TYPES).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted">
          <ChevronDownIcon />
        </span>
      </div>
      {error && (
        <p id={id} className="px-3.5 pb-3 text-sm font-semibold text-over">
          {error}
        </p>
      )}
    </div>
  );
}
