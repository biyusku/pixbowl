import { type SubmitEvent, useState } from "react";
import { changeEntry, type Entry, type EntryPatch, type Meta, removeEntry } from "../api.ts";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { formatAmount, formatDate, formatTime, shortDay, zonedTime } from "../format.ts";
import { AmountField, Check, Dialog, Field, GeneralProblems, problemsOf, Segmented } from "../form.tsx";
import { TrashIcon } from "../icons.tsx";
import { leadOf } from "../labels.ts";
import { Button, cardClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { confidenceOf } from "./defaults.ts";
import { dayQuestion } from "./entry-day.ts";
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
    values: Object.fromEntries(Object.entries(entry.precise_nutrients).map(([key, amount]) => [key, amountText(amount)])),
    quantity: entry.quantity_text ?? "",
    meal: entry.meal,
    // Saati olan kaydın tarihi yendiği takvim günüdür; gün sınırından önce yenen kayıt bir önceki güne yazılmış olabilir.
    date: entry.eaten_at === null ? entry.day : formatDate(entry.eaten_at, meta.time_zone),
    time: entry.eaten_at === null ? "" : formatTime(entry.eaten_at, meta.time_zone),
    /** Gün sorusunun yanıtı; dokunulmadıysa yok. */
    day: undefined as string | undefined,
    guessed: entry.confidence === "low",
  };
  const [form, setForm] = useState(initial);
  const set = (change: Partial<typeof initial>) => setForm((current) => ({ ...current, ...change }));
  const { submit, busy, error } = useSubmit(async (patch: EntryPatch, key) => onChanged(await changeEntry(entry.id, patch, key)));
  const removal = useSubmit(async (_body: null, key) => onRemoved(await removeEntry(entry.id, key)));
  const fields = ["grams", "grams_basis", "meal", "eaten_at", "day"];
  if (isFree) fields.push("name", "quantity_text", ...nutrientFields(meta.nutrients));
  const server = problemsOf(error, fields, meta.nutrients);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const at = (field: string) => unclear[field] ?? server.at(field);
  const question = dayQuestion(entry, initial, form, meta);
  const day = form.day ?? question?.selected;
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
    const isMoved = form.date !== initial.date || form.time !== initial.time;
    const patch: EntryPatch = {
      ...(form.name !== initial.name && { name: form.name.trim() }),
      // Boşaltılan kutu 0 gibi reddedilir; gram silinemez.
      ...(form.grams !== initial.grams && { grams: parseAmount(form.grams) ?? ("" as unknown as number) }),
      ...(form.withShell !== initial.withShell && { grams_basis: form.withShell ? "with_shell" : "eaten" }),
      ...(nutrients.length > 0 && { nutrients: Object.fromEntries(nutrients) }),
      ...(form.quantity !== initial.quantity && { quantity_text: form.quantity.trim() || null }),
      ...(form.meal !== initial.meal && { meal: form.meal }),
      // Saat boşsa kayıt yalnızca güne yazılır; doluysa tarihle birlikte gider. Gün sorulmadıysa sunucu bulur, sorulduysa görünen gider.
      ...(isMoved && { eaten_at: form.time === "" ? form.date : zonedTime(form.date, form.time, meta.time_zone) }),
      ...(question && day && (isMoved || day !== entry.day) && { day }),
      ...(form.guessed !== initial.guessed && { confidence: confidenceAfter(entry, form.guessed) }),
    };
    if (Object.keys(patch).length === 0) onClose();
    else void submit(patch, (content) => content);
  }

  return (
    <Dialog title="Kaydı düzelt" onClose={onClose} roomy>
      <form onSubmit={save} noValidate className="flex flex-col gap-5">
        <GeneralProblems problems={[...server.general, ...removalProblems]} />
        <Current entry={entry} meta={meta} />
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
        <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-3">
          <Field label="Gün" type="date" value={form.date} onChange={(date) => set({ date, day: undefined })} error={at("eaten_at") ?? at("day")} />
          <Field label="Saat" type="time" value={form.time} onChange={(time) => set({ time })} />
        </div>
        {question && (
          <Segmented
            label="Hangi güne yazılsın?"
            options={Object.fromEntries(question.days.map((option) => [option, shortDay(option, meta.today)]))}
            value={day}
            onChange={(chosen) => set({ day: chosen })}
          />
        )}
        <Check label="Değerler tahmin" checked={form.guessed} onChange={(guessed) => set({ guessed })} />
        <Button type="submit" disabled={busy || removal.busy}>
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </Button>
        {/* Silme ana düğmeden çizgiyle ayrılır; geri alınabildiği için ayrıca sorulmaz. */}
        <div className="-mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t-[1.5px] border-line px-5 pt-3">
          <p className="text-sm text-muted">Silinen kayıt bildirimden geri alınır.</p>
          <button
            type="button"
            disabled={busy || removal.busy}
            onClick={() => removal.submit(null, () => null)}
            className="-mr-2 inline-flex min-h-12 items-center gap-2 rounded-control px-2 font-semibold text-over disabled:opacity-60"
          >
            <TrashIcon />
            {removal.busy ? "Siliniyor…" : "Kaydı sil"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** "80 g kabuğuyla, yenen 56 g". Kabuklu tartımın sonucu yalnızca burada yazar; listede satır sade kalır. */
function weightText({ grams, grams_basis, edible_grams }: Entry): string | null {
  if (grams === null) return null;
  const weight = formatAmount(grams, "g");
  return grams_basis === "with_shell" && edible_grams !== null ? `${weight} kabuğuyla, yenen ${formatAmount(edible_grams, "g")}` : weight;
}

/** Düzeltilen kaydın şimdiki hali: adı, kalorisi, miktarı ve notu. Değerler sunucunun kaydettiğidir. */
function Current({ entry, meta }: { entry: Entry; meta: Meta }) {
  const lead = leadOf(meta.nutrients);
  const value = lead && entry.nutrients[lead.key];
  const facts = [
    value !== undefined && lead && formatAmount(value, lead.unit),
    weightText(entry),
    entry.quantity_text,
  ].filter(Boolean);
  return (
    <div className={`${cardClass} px-[18px] py-4`}>
      <p className="text-lg font-bold break-words">{entry.name}</p>
      {facts.length > 0 && <p className="mt-0.5 text-muted">Şimdi: {facts.join(", ")}</p>}
      {entry.note && (
        <p className="mt-2 break-words">
          <span className="text-muted">Not:</span> {entry.note}
        </p>
      )}
    </div>
  );
}

/** İşaret kalkınca güven, kaynağın izin verdiği kadar yükselir; kaynağı tahmin olan kayıt en çok "orta" olur. */
function confidenceAfter(entry: Entry, guessed: boolean): Entry["confidence"] {
  if (guessed) return "low";
  const allowed = confidenceOf({ source: entry.source, verified: false });
  return allowed === "low" ? "medium" : allowed;
}
