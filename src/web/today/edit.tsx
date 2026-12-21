import { type SubmitEvent, useState } from "react";
import { changeEntry, type Entry, type EntryPatch, type Meta, removeEntry } from "../api.ts";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { AmountField, Check, Dialog, Field, GeneralProblems, problemsOf } from "../form.tsx";
import { Button } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { confidenceOf } from "./defaults.ts";
import { MealChoice } from "./meal-choice.tsx";
import { NutrientFields, nutrientFields } from "./nutrient-fields.tsx";

type Props = {
  entry: Entry;
  meta: Meta;
  onChanged: (result: Awaited<ReturnType<typeof changeEntry>>) => void;
  onRemoved: (result: Awaited<ReturnType<typeof removeEntry>>) => void;
  onClose: () => void;
};

/** Kutular kaydın şimdiki değerleriyle dolu gelir; yalnızca değişenler gönderilir. */
export function EditDialog({ entry, meta, onChanged, onRemoved, onClose }: Props) {
  const isFree = entry.food_id === null;
  const initial = {
    name: entry.name,
    grams: amountText(entry.grams),
    withShell: entry.grams_basis === "with_shell",
    values: Object.fromEntries(Object.entries(entry.nutrients).map(([key, amount]) => [key, amountText(amount)])),
    quantity: entry.quantity_text ?? "",
    meal: entry.meal,
    day: entry.day,
    guessed: entry.confidence === "low",
  };
  const [form, setForm] = useState(initial);
  const set = (change: Partial<typeof initial>) => setForm((current) => ({ ...current, ...change }));
  const { submit, busy, error } = useSubmit(async (patch: EntryPatch, key) => onChanged(await changeEntry(entry.id, patch, key)));
  const removal = useSubmit(async (_body: null, key) => onRemoved(await removeEntry(entry.id, key)));
  const fields = ["grams", "grams_basis", "meal", "eaten_at"];
  if (isFree) fields.push("name", "quantity_text", ...nutrientFields(meta.nutrients));
  const server = problemsOf(error, fields, meta.nutrients);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const at = (field: string) => unclear[field] ?? server.at(field);
  const removalProblems = problemsOf(removal.error, [], meta.nutrients).general;

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const texts = { grams: form.grams, ...Object.fromEntries(Object.entries(form.values).map(([key, text]) => [`nutrients.${key}`, text])) };
    const questions = ambiguousFields(texts);
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    const nutrients = Object.entries(form.values).flatMap(([key, text]) =>
      // Silinen değer sıfır değil, yeniden "bilinmiyor" olur.
      text === (initial.values[key] ?? "") ? [] : [[key, parseAmount(text) ?? null]],
    );
    const patch: EntryPatch = {
      ...(form.name !== initial.name && { name: form.name.trim() }),
      // Boşaltılan kutu 0 gibi reddedilir; gram silinemez.
      ...(form.grams !== initial.grams && { grams: parseAmount(form.grams) ?? ("" as unknown as number) }),
      ...(form.withShell !== initial.withShell && { grams_basis: form.withShell ? "with_shell" : "eaten" }),
      ...(nutrients.length > 0 && { nutrients: Object.fromEntries(nutrients) }),
      ...(form.quantity !== initial.quantity && { quantity_text: form.quantity.trim() || null }),
      ...(form.meal !== initial.meal && { meal: form.meal }),
      ...(form.day !== initial.day && { eaten_at: form.day }),
      ...(form.guessed !== initial.guessed && { confidence: confidenceAfter(entry, form.guessed) }),
    };
    if (Object.keys(patch).length === 0) onClose();
    else void submit(patch, (content) => content);
  }

  return (
    <Dialog title={isFree ? "Kaydı düzelt" : entry.name} onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-5">
        <GeneralProblems problems={[...server.general, ...removalProblems]} />
        {isFree && <Field label="Ad" value={form.name} onChange={(name) => set({ name })} error={at("name")} />}
        {entry.grams !== null && (
          <AmountField label="Gram" unit="g" value={form.grams} onChange={(grams) => set({ grams })} error={at("grams")} />
        )}
        {entry.edible_ratio !== null && (
          <Check
            label="Kabuğuyla tarttım"
            checked={form.withShell}
            onChange={(withShell) => set({ withShell })}
            error={at("grams_basis")}
          />
        )}
        {isFree && (
          <NutrientFields
            nutrients={meta.nutrients}
            values={form.values}
            onChange={(values) => set({ values })}
            errorAt={at}
          />
        )}
        <MealChoice value={form.meal} onChange={(meal) => set({ meal })} error={at("meal")} />
        {isFree && (
          <Field
            label="Miktar"
            value={form.quantity}
            onChange={(quantity) => set({ quantity })}
            error={at("quantity_text")}
          />
        )}
        <Field
          label="Gün"
          type="date"
          value={form.day}
          onChange={(day) => set({ day })}
          error={at("eaten_at")}
          hint={entry.eaten_at !== null && form.day !== initial.day ? "Gün değişince kaydın saati silinir" : undefined}
        />
        <Check label="Değerler tahmin" checked={form.guessed} onChange={(guessed) => set({ guessed })} />
        {entry.note && (
          <p className="break-words">
            <span className="text-muted">Not:</span> {entry.note}
          </p>
        )}
        <Button type="submit" disabled={busy || removal.busy}>
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        <Button secondary disabled={busy || removal.busy} onClick={() => removal.submit(null, () => null)}>
          {removal.busy ? "Siliniyor…" : "Kaydı sil"}
        </Button>
      </form>
    </Dialog>
  );
}

/** İşaret kalkınca güven, kaynağın izin verdiği kadar yükselir; kaynağı tahmin olan kayıt en çok "orta" olur. */
function confidenceAfter(entry: Entry, guessed: boolean): Entry["confidence"] {
  if (guessed) return "low";
  const allowed = confidenceOf({ source: entry.source, verified: false });
  return allowed === "low" ? "medium" : allowed;
}
