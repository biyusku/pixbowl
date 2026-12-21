import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { addEntry, type ApiError, type Entry, type Food, type Meta, type NewEntry, searchLibrary, type Warning } from "../api.ts";
import {
  AmountField,
  Check,
  Dialog,
  ErrorMessage,
  Field,
  GeneralProblems,
  problemsOf,
  Segmented,
} from "../form.tsx";
import { formatAmount, formatPercent } from "../format.ts";
import { leadOf } from "../labels.ts";
import { Button, cardClass, ErrorText, linkClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { MealChoice } from "./meal-choice.tsx";
import { NutrientFields, nutrientFields } from "./nutrient-fields.tsx";
import { confidenceOf, likelyMeal, timeFor } from "./defaults.ts";
import type { Written } from "./use-day.ts";

type Props = {
  /** Kaydın yazılacağı gün: sayfada görünen. */
  date: string;
  meta: Meta;
  onAdded: (written: Written & { warnings: Warning[] }) => void;
  onClose: () => void;
};

export function AddDialog(props: Props) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Food | "free">();
  const back = () => setChosen(undefined);
  return (
    <Dialog title={chosen === "free" ? "Serbest kayıt" : (chosen?.name ?? "Kayıt ekle")} onClose={props.onClose}>
      {chosen === "free" ? (
        <FreeForm {...props} name={query.trim()} onBack={back} />
      ) : chosen ? (
        <FoodForm {...props} food={chosen} onBack={back} />
      ) : (
        <Library meta={props.meta} query={query} onQuery={setQuery} onPick={setChosen} />
      )}
    </Dialog>
  );
}

type LibraryProps = { meta: Meta; query: string; onQuery: (query: string) => void; onPick: (food: Food | "free") => void };

function Library({ meta, query, onQuery, onPick }: LibraryProps) {
  const [result, setResult] = useState<{ foods: Food[]; total: number }>();
  const [error, setError] = useState<ApiError>();
  const input = useRef<HTMLDivElement>(null);
  const lead = leadOf(meta.nutrients);

  useEffect(() => input.current?.querySelector("input")?.focus(), []);
  useEffect(() => {
    let current = true;
    const search = setTimeout(
      () =>
        searchLibrary(query).then(
          (found) => {
            if (!current) return;
            setResult(found);
            setError(undefined);
          },
          (failure) => current && setError(failure),
        ),
      query === "" ? 0 : 150,
    );
    return () => {
      current = false;
      clearTimeout(search);
    };
  }, [query]);

  return (
    <>
      <div ref={input}>
        <Field label="Yiyecek ara" type="search" enterKeyHint="search" value={query} onChange={onQuery} />
      </div>
      {error && (
        <ErrorText>
          <ErrorMessage error={error} />
        </ErrorText>
      )}
      {result && result.foods.length > 0 && (
        <ul className={`divide-y divide-line ${cardClass}`}>
          {result.foods.map((food) => {
            const energy = lead && food.nutrients_per_100g[lead.key];
            const portion = food.default_portion_g && `porsiyonu ${formatAmount(food.default_portion_g, "g")}`;
            return (
              <li key={food.id}>
                <button
                  type="button"
                  onClick={() => onPick(food)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left -outline-offset-2 "
                >
                  <span>
                    <span className="block font-semibold">{food.name}</span>
                    <span className="block text-sm text-muted">{[food.brand, portion].filter(Boolean).join(", ")}</span>
                  </span>
                  {lead && energy !== undefined && (
                    <span className="shrink-0 text-right text-sm text-muted">
                      100 g’da
                      <span className="block font-semibold text-ink">{formatAmount(energy, lead.unit)}</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {result && result.foods.length < result.total && (
        <p className="text-sm text-muted">
          {result.total} yiyeceğin ilk {result.foods.length} tanesi. Aramaya birkaç harf daha ekle.
        </p>
      )}
      {result?.total === 0 && (
        <p className="text-muted">{query.trim() === "" ? "Kütüphanede henüz yiyecek yok." : "Kütüphanede bulunamadı."}</p>
      )}
      <Button secondary onClick={() => onPick("free")}>
        Kütüphanede yok, kendim yazacağım
      </Button>
    </>
  );
}

function FoodForm({ food, date, meta, onAdded, onBack }: Props & { food: Food; onBack: () => void }) {
  const [grams, setGrams] = useState(amountText(food.default_portion_g));
  const [withShell, setWithShell] = useState(false);
  const [guessed, setGuessed] = useState(false);
  const [meal, setMeal] = useState<Entry["meal"]>(() => likelyMeal(meta));
  const { submit, busy, error } = useSubmit(async (entry: NewEntry, key) => onAdded(await addEntry(entry, key)));
  const server = problemsOf(error, ["grams", "grams_basis", "meal"], meta.nutrients);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const at = (field: string) => unclear[field] ?? server.at(field);
  const form = useRef<HTMLFormElement>(null);

  // Hazır gelen porsiyon seçili durur: doğruysa dokunmadan kaydedilir, değilse üstüne yazılır.
  useEffect(() => form.current?.querySelector("input")?.select(), []);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields({ grams });
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    const entry = {
      food_id: food.id,
      grams: parseAmount(grams),
      ...(withShell && { grams_basis: "with_shell" as const }),
      meal,
      source: food.source,
      confidence: guessed ? ("low" as const) : confidenceOf(food),
    };
    void submit(entry, (content) => ({ ...content, eaten_at: timeFor(date, meta) }));
  }

  return (
    <form ref={form} onSubmit={save} noValidate className="flex flex-col gap-5">
      <GeneralProblems problems={server.general} />
      <AmountField label="Gram" unit="g" enterKeyHint="done" value={grams} onChange={setGrams} error={at("grams")} />
      {food.edible_ratio !== null && (
        <Check
          label="Kabuğuyla tarttım"
          hint={`Yenen kısmı ${formatPercent(Number((food.edible_ratio * 100).toPrecision(12)))}; gerisi sayılmaz`}
          checked={withShell}
          onChange={setWithShell}
          error={at("grams_basis")}
        />
      )}
      <MealChoice value={meal} onChange={setMeal} error={at("meal")} />
      <Check label="Gramı tahmin ettim" checked={guessed} onChange={setGuessed} />
      <Button type="submit" disabled={busy}>
        {busy ? "Kaydediliyor…" : "Kaydet"}
      </Button>
      <button type="button" onClick={onBack} className={`min-h-12 self-center ${linkClass}`}>
        Başka yiyecek seç
      </button>
    </form>
  );
}

/** Değerlerin nereden geldiği sorulur, çünkü yalnızca kullanıcı bilir. Kaynak ve güven bundan çıkar. */
const ORIGINS = {
  guess: { label: "Tahmin", source: "general_estimate", confidence: "low" },
  label: { label: "Etiketten", source: "label", confidence: "high" },
} as const;

function FreeForm({ name: initialName, date, meta, onAdded, onBack }: Props & { name: string; onBack: () => void }) {
  const [name, setName] = useState(initialName);
  const [values, setValues] = useState<Record<string, string>>({});
  const [quantity, setQuantity] = useState("");
  const [meal, setMeal] = useState<Entry["meal"]>(() => likelyMeal(meta));
  const [origin, setOrigin] = useState<keyof typeof ORIGINS>("guess");
  const { submit, busy, error } = useSubmit(async (entry: NewEntry, key) => onAdded(await addEntry(entry, key)));
  const server = problemsOf(error, ["name", "quantity_text", "meal", ...nutrientFields(meta.nutrients)], meta.nutrients);
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const at = (field: string) => unclear[field] ?? server.at(field);
  const form = useRef<HTMLFormElement>(null);

  // Aranan ad buraya taşındıysa sıradaki kutu ilk değerdir.
  useEffect(() => form.current?.querySelectorAll("input")[initialName === "" ? 0 : 1]?.focus(), [initialName]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields(Object.fromEntries(Object.entries(values).map(([key, text]) => [`nutrients.${key}`, text])));
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    const { source, confidence } = ORIGINS[origin];
    // Boş kutu gönderilmez: "bilinmiyor" ile "sıfır" ayrı şeylerdir.
    const nutrients = Object.fromEntries(
      Object.entries(values).flatMap(([key, text]) => {
        const amount = parseAmount(text);
        return amount === undefined ? [] : [[key, amount]];
      }),
    );
    const entry = {
      name: name.trim(),
      nutrients,
      ...(quantity.trim() !== "" && { quantity_text: quantity.trim() }),
      meal,
      source,
      confidence,
    };
    void submit(entry, (content) => ({ ...content, eaten_at: timeFor(date, meta) }));
  }

  return (
    <form ref={form} onSubmit={save} noValidate className="flex flex-col gap-5">
      <GeneralProblems problems={server.general} />
      <Field label="Ad" value={name} onChange={setName} error={at("name")} />
      <NutrientFields nutrients={meta.nutrients} values={values} onChange={setValues} errorAt={at} />
      <p className="-mt-2 text-sm text-muted">Yenen miktarın toplam değerleri. Bilmediğini boş bırak; olmadığını bildiğine 0 yaz (kahvede protein, takviyede kalori), yoksa gün eksik veri gösterir.</p>
      <Segmented
        label="Değerler nereden?"
        options={{ guess: ORIGINS.guess.label, label: ORIGINS.label.label }}
        value={origin}
        onChange={setOrigin}
      />
      <MealChoice value={meal} onChange={setMeal} error={at("meal")} />
      <Field
        label="Miktar"
        hint="İsteğe bağlı, örnek: 1 porsiyon"
        value={quantity}
        onChange={setQuantity}
        error={at("quantity_text")}
      />
      <Button type="submit" disabled={busy}>
        {busy ? "Kaydediliyor…" : "Kaydet"}
      </Button>
      <button type="button" onClick={onBack} className={`min-h-12 self-center ${linkClass}`}>
        Kütüphaneye dön
      </button>
    </form>
  );
}
