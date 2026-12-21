import { type SubmitEvent, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { type NewTarget, type NutrientTarget, type TargetList, writeTargets } from "../api.ts";
import { AmountField, DayField, DescribedChoice, Dialog, GeneralProblems, problemsOf } from "../form.tsx";
import { dayInSentence, formatAmount } from "../format.ts";
import { TARGET_TYPES, targetTypeText } from "../labels.ts";
import { Button } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { TARGET_TYPE_MEANINGS } from "../../server/services/status.ts";

type Props = {
  item: NutrientTarget;
  /** Sunucunun günü; başlangıcın ilk değeri. */
  today: string;
  onSaved: (current: TargetList, text: string) => void;
  onClose: () => void;
};

export const TYPE_OPTIONS = {
  min: { name: TARGET_TYPES.min, meaning: TARGET_TYPE_MEANINGS.min },
  max: { name: TARGET_TYPES.max, meaning: TARGET_TYPE_MEANINGS.max },
  around: { name: TARGET_TYPES.around, meaning: TARGET_TYPE_MEANINGS.around },
};

/** Bir besinin hedefi: miktarı, türü, başladığı gün. Hedefi olmayan besinde miktar ve tür boş gelir, değer önerilmez. */
export function TargetDialog({ item, today, onSaved, onClose }: Props) {
  const { key: nutrient_key, name, unit, target } = item;
  const [amount, setAmount] = useState(amountText(target?.amount));
  const [type, setType] = useState(target?.type);
  const [from, setFrom] = useState(today);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const { submit, busy, error } = useSubmit(async (change: NewTarget, key) => {
    const { current } = await writeTargets([change], key);
    onSaved(current, `${name}: ${targetTypeText(change.type)} ${formatAmount(change.amount ?? 0, unit)}, ${startText(change.valid_from, today)}`);
  });
  const server = problemsOf(error, ["amount", "type", "valid_from"], [item]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields({ amount });
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    // Boş miktar servise null gitmez: null hedefi kaldırır. Boş metin reddedilir ve nedeni kutunun altında yazar.
    const change = { nutrient_key, amount: parseAmount(amount) ?? "", type: type ?? "", valid_from: from } as NewTarget;
    void submit(change, (content) => content);
  }

  return (
    <Dialog title={name} onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-3.5">
        <GeneralProblems problems={server.general} />
        <AmountField label="günde" aria-label={`Günde kaç ${unit}`} unit={unit} value={amount} onChange={setAmount} error={unclear.amount ?? server.at("amount")} />
        <DescribedChoice label="Hedefin türü" hideLabel options={TYPE_OPTIONS} value={type} onChange={setType} error={server.at("type")} />
        <DayField label="Başlangıç" value={from} onChange={setFrom} error={server.at("valid_from")} />
        <Button type="submit" disabled={busy}>
          Kaydet
        </Button>
      </form>
    </Dialog>
  );
}

/** "bugünden itibaren", "15 Aralık’tan itibaren". */
export const startText = (day: string, today: string) => `${day === today ? "bugünden" : dayInSentence(day, today, "from")} itibaren`;
