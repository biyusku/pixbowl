import { type SubmitEvent, useCallback, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { type ApiError, getTargetPast, type NewTarget, type NutrientTarget, type TargetHistory, type TargetList, writeTargets } from "../api.ts";
import { AmountField, DayField, DescribedChoice, Dialog, ErrorMessage, GeneralProblems, problemsOf } from "../form.tsx";
import { dayInSentence } from "../format.ts";
import { TARGET_TYPES } from "../labels.ts";
import { Button } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { useSubmit } from "../use-submit.ts";
import { type EffectText, effectTexts, periodText, rowText } from "./effect.ts";
import { TARGET_TYPE_MEANINGS } from "../../server/services/status.ts";

type Props = {
  item: Pick<NutrientTarget, "key" | "name" | "unit" | "target">;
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

const focusOnMount = (element: HTMLElement | null) => element?.focus();

/**
 * Bir besinin hedefi: miktarı, türü, başladığı gün; altında geçmişi. Kaydetmeden önce hangi günlerin değişeceğini
 * söyler; bunun için geçmişi bekler. Hedefi olmayan besinde miktar ve tür boş gelir, değer önerilmez.
 */
export function TargetDialog({ item, today, onSaved, onClose }: Props) {
  const { key: nutrient_key, name, unit, target } = item;
  const [amount, setAmount] = useState(amountText(target?.amount));
  const [type, setType] = useState(target?.type);
  const [from, setFrom] = useState(today);
  const [removing, setRemoving] = useState<"never" | "now" | "returned">("never");
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const { data: past, error: pastError, reload } = useLoaded(useCallback(() => getTargetPast(nutrient_key), [nutrient_key]));
  const { submit, busy, error } = useSubmit(async (change: NewTarget, key) => {
    const { current } = await writeTargets([change], key);
    const what = change.amount === null ? "hedef kaldırıldı" : rowText({ amount: change.amount, type: change.type }, unit);
    onSaved(current, `${name}: ${what}, ${startText(change.valid_from, today)}`);
  });
  const isRemoval = removing === "now";
  const server = problemsOf(error, isRemoval ? ["valid_from"] : ["amount", "type", "valid_from"], [item]);
  const start = (
    <>
      <DayField label="Başlangıç" value={from} onChange={setFrom} error={server.at("valid_from")} />
      {past && <Effects texts={effectTexts(from, past, unit, isRemoval)} />}
    </>
  );

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields({ amount });
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    // Boş miktar servise null gitmez: null hedefi kaldırır. Boş metin reddedilir ve nedeni kutunun altında yazar.
    const change = { nutrient_key, amount: parseAmount(amount) ?? "", type: type ?? "", valid_from: from } as NewTarget;
    void submit(change, (content) => content);
  }

  function remove(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Kaldırma da bir satırdır ve satırın türü olur; son satırınki korunur.
    const removal: NewTarget = { nutrient_key, amount: null, type: past?.history[0]?.type ?? "min", valid_from: from };
    void submit(removal, (content) => content);
  }

  if (isRemoval) {
    return (
      <Dialog title={name} onClose={onClose}>
        <form onSubmit={remove} noValidate className="flex flex-col gap-3.5">
          <GeneralProblems problems={server.general} />
          {/* Pencerenin içi değişti: ekran okuyucu ve klavye buradan başlar. */}
          <p ref={focusOnMount} tabIndex={-1} className="rounded-sm px-1">
            Seçtiğin günden başlayarak {name} için hedef olmaz. Önceki günler ve geçmiş kalır.
          </p>
          {start}
          <Button type="submit" disabled={busy}>
            Hedefi kaldır
          </Button>
          <Button secondary onClick={() => setRemoving("returned")}>
            Vazgeç
          </Button>
        </form>
      </Dialog>
    );
  }

  const canRemove = past?.history.some((row) => row.state !== "past" && row.amount !== null);
  return (
    <Dialog title={name} onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-3.5">
        <GeneralProblems problems={server.general} />
        <AmountField label="günde" aria-label={`Günde kaç ${unit}`} unit={unit} value={amount} onChange={setAmount} error={unclear.amount ?? server.at("amount")} />
        <DescribedChoice label="Hedefin türü" hideLabel options={TYPE_OPTIONS} value={type} onChange={setType} error={server.at("type")} />
        {start}
        <Button type="submit" disabled={busy || !past}>
          Kaydet
        </Button>
      </form>
      {past ? (
        <History past={past} unit={unit} />
      ) : (
        <HistoryState error={pastError} onRetry={reload} />
      )}
      {canRemove && (
        <button
          type="button"
          autoFocus={removing === "returned"}
          onClick={() => setRemoving("now")}
          className="mx-auto min-h-12 rounded-control px-4 font-bold text-over"
        >
          Hedefi kaldır
        </button>
      )}
    </Dialog>
  );
}

/** Geçmiş gelmeden ya da gelmeyince: etkisi söylenemeyen hedef kaydedilmez, nedeni yazar. */
export function HistoryState({ error, onRetry }: { error: ApiError | undefined; onRetry: () => void }) {
  if (!error) return <p className="px-1 text-sm text-muted">Geçmiş yükleniyor…</p>;
  return (
    <div role="alert" className="flex flex-col items-start gap-3 px-1">
      <p>
        Hedefin geçmişi okunamadı; neyin değişeceği bilinmeden kaydedilmez. <ErrorMessage error={error} reading />
      </p>
      <Button secondary className="" onClick={onRetry}>
        Yeniden dene
      </Button>
    </div>
  );
}

/** Başlangıç gününün etkisi. Geçmişi değiştiren uyarı renginde; gün değiştikçe ekran okuyucu yenisini duyar. */
export function Effects({ texts }: { texts: EffectText[] }) {
  return (
    <div aria-live="polite" className="contents">
      {texts.map(({ text, warn }) => (
        <p key={text} className={`px-1 text-[14.5px] leading-snug ${warn ? "font-semibold text-low" : "text-muted"}`}>
          {text}
        </p>
      ))}
    </div>
  );
}

/** Kapalıyken en yeni bu kadar satır görünür. */
const SHOWN = 3;

function History({ past, unit }: { past: TargetHistory; unit: string }) {
  const [all, setAll] = useState(false);
  if (past.history.length === 0) return null;
  const rows = all ? past.history : past.history.slice(0, SHOWN);
  return (
    <section aria-labelledby="hedef-gecmisi" className="px-1">
      <h3 id="hedef-gecmisi" className="text-[15px] type-strong">
        Geçmiş
      </h3>
      <ul className="mt-1.5 flex flex-col gap-1 text-sm">
        {rows.map((row, index) => (
          <li key={row.valid_from} className="flex flex-wrap justify-between gap-x-3">
            <span className="text-muted">{periodText(index, past)}</span>
            <span className={`ml-auto tabular-nums ${row.state === "past" ? "text-muted" : "font-semibold"}`}>{rowText(row, unit)}</span>
          </li>
        ))}
      </ul>
      {!all && past.history.length > SHOWN && (
        <button type="button" onClick={() => setAll(true)} className="-ml-1 min-h-12 rounded-control px-1 text-sm font-semibold text-ember-text">
          Geçmişin tamamı
        </button>
      )}
    </section>
  );
}

/** "bugünden itibaren", "15 Aralık’tan itibaren". */
export const startText = (day: string, today: string) => `${day === today ? "bugünden" : dayInSentence(day, today, "from")} itibaren`;
