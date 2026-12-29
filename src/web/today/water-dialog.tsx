import { type SubmitEvent, useId, useState } from "react";
import { isWater } from "../../server/services/water-nutrient.ts";
import { amountText, parseWhole } from "../amount.ts";
import { addWater, type Drink, getTargetList, type Meta, type NewDrink, type NutrientSummary, type NutrientTarget, removeWater, type Summary, type WaterResult } from "../api.ts";
import { AmountField, Dialog, ErrorMessage, GeneralProblems, problemsOf } from "../form.tsx";
import { formatAmount, formatLitres, formatTime } from "../format.ts";
import { ChevronRightIcon, TrashIcon } from "../icons.tsx";
import { targetTypeText } from "../labels.ts";
import { Button, cardClass, ErrorText } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { timeFor } from "./defaults.ts";

type Props = {
  /** Suyun yazılacağı gün: sayfada görünen. */
  date: string;
  meta: Meta;
  water: NonNullable<Summary["water"]>;
  nutrient: NutrientSummary;
  onAdded: (result: WaterResult) => void;
  onRemoved: (result: WaterResult) => void;
  /** Hedef satırına basıldı. Görünen gün eski olabilir, bu bugünün hedefidir. */
  onTarget: (item: NutrientTarget) => void;
  onClose: () => void;
};

/** Sık kullanılan kaplar, ml. */
const SIZES = [200, 250, 330, 500];

/** Su penceresi: miktar ve ekleme; altında günün su kayıtları ve hedefi. */
export function WaterDialog({ date, meta, water, nutrient, onAdded, onRemoved, onTarget, onClose }: Props) {
  const [amount, setAmount] = useState(amountText(water.next_amount_ml));
  const adding = useSubmit(async (drink: NewDrink, key) => onAdded(await addWater(drink, key)));
  const removing = useSubmit(async (id: number, key) => onRemoved(await removeWater(id, key)));
  const opening = useSubmit(async () => {
    const item = (await getTargetList()).targets.find(isWater);
    if (item) onTarget(item);
  });
  const busy = adding.busy || removing.busy;
  const server = problemsOf(adding.error, ["amount_ml"]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // Boş kutunun hatasını da servis söyler.
    const amount_ml = (parseWhole(amount) ?? "") as number;
    void adding.submit({ amount_ml }, (content) => ({ ...content, drunk_at: timeFor(date, meta) }));
  }

  return (
    <Dialog title="Su" onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-2.5">
        <GeneralProblems problems={[...server.general, ...problemsOf(removing.error, []).general]} />
        <AmountField label="Miktar" hideLabel unit="ml" inputMode="numeric" enterKeyHint="done" value={amount} onChange={setAmount} error={server.at("amount_ml")} />
        <Sizes value={parseWhole(amount)} onChange={(size) => setAmount(amountText(size))} />
        <Button type="submit" disabled={busy} className="mt-1 w-full">
          {adding.busy ? "Ekleniyor…" : "Ekle"}
        </Button>
      </form>
      <div className={`${cardClass} divide-y divide-line px-4 py-1`}>
        {water.drinks.length > 0 && (
          <ul aria-label="Günün suyu" className="divide-y divide-line">
            {water.drinks.map((drink) => (
              <DrinkRow key={drink.id} drink={drink} timeZone={meta.time_zone} disabled={busy} onRemove={() => removing.submit(drink.id, (id) => id)} />
            ))}
          </ul>
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          disabled={opening.busy}
          onClick={() => opening.submit(null, () => null)}
          className="flex min-h-12 w-full items-center gap-2 py-1.5 text-left font-semibold"
        >
          <span className="mr-auto">Hedef</span>
          <Goal target={nutrient.target} />
          <ChevronRightIcon />
        </button>
      </div>
      {opening.error && (
        <ErrorText>
          <ErrorMessage error={opening.error} reading />
        </ErrorText>
      )}
    </Dialog>
  );
}

/** Hazır miktarlar: seçilen, kutuya yazılır. Kutudaki sayı bunlardan biri değilse hiçbiri seçili değildir. */
function Sizes({ value, onChange }: { value: number | undefined; onChange: (size: number) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="sr-only">Hazır miktarlar</legend>
      <div className="grid grid-cols-4 gap-2">
        {SIZES.map((size) => (
          <label
            key={size}
            className="grid min-h-12 cursor-pointer place-items-center rounded-control border-[1.5px] border-line bg-card font-bold tabular-nums outline-offset-2 has-checked:border-2 has-checked:border-ink has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid"
          >
            <input type="radio" name={name} checked={value === size} onChange={() => onChange(size)} className="sr-only" />
            <span>
              {size}
              <span className="sr-only"> ml</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type DrinkRowProps = { drink: Drink; timeZone: string; disabled: boolean; onRemove: () => void };

/** Saati bilinmeyen su, saatlilerin altındadır ve bunu söyler. */
function DrinkRow({ drink: { drunk_at, amount_ml }, timeZone, disabled, onRemove }: DrinkRowProps) {
  const time = drunk_at === null ? "saatsiz" : formatTime(drunk_at, timeZone);
  const amount = formatAmount(amount_ml, "ml");
  return (
    <li className="flex min-h-12 items-center">
      <span className="min-w-[58px] pr-2 text-muted tabular-nums">{time}</span>
      <span className="font-semibold tabular-nums">{amount}</span>
      <button
        type="button"
        disabled={disabled}
        aria-label={`Sil: ${time}, ${amount}`}
        onClick={onRemove}
        className="-mr-3.5 ml-auto grid size-12 shrink-0 place-items-center rounded-control text-muted -outline-offset-2 disabled:opacity-60"
      >
        <TrashIcon />
      </button>
    </li>
  );
}

/** "günde 2 litre"; üst sınırda "günde en çok 2 litre". */
function Goal({ target }: Pick<NutrientSummary, "target">) {
  if (!target) return <span className="shrink-0 font-bold text-ember-text">Hedef koy</span>;
  const type = target.type === "min" ? "" : `${targetTypeText(target.type)} `;
  return <span className="text-right text-sm font-normal text-muted">{`günde ${type}${formatLitres(target.amount)} litre`}</span>;
}
