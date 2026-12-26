import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { addEntry, type ApiError, type Entry, type Food, type Meta, type NewEntry, removeFood, searchLibrary, type Warning } from "../api.ts";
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
import { RemoveRow } from "./remove-row.tsx";
import type { Day, Written } from "./use-day.ts";

type Props = {
  /** Kaydın yazılacağı gün: sayfada görünen. */
  date: string;
  meta: Meta;
  onAdded: (written: Written & { warnings: Warning[] }) => void;
  onFoodRemoved: (food: Food) => void;
};

type AddDialogProps = Pick<Props, "onAdded" | "onFoodRemoved"> & {
  /** Gün yüklenmeden de açılır; yüklenince içi dolar. */
  day: Pick<Day, "date" | "meta"> | undefined;
  error: ApiError | undefined;
  onRetry: () => void;
  onClose: () => void;
};

/**
 * Kayıt ekleme penceresi. En üstte kip seçimi (kütüphaneden ya da serbest kayıt); kütüphanede ara, yiyeceği seç,
 * miktarı yaz, kaydet: açıldıktan sonra üç dokunuş. Aranan ad serbest kayda geçerken ad kutusuna taşınır.
 */
export function AddDialog({ day, error, onRetry, onClose, onAdded, onFoodRemoved }: AddDialogProps) {
  return (
    <Dialog title="Kayıt ekle" onClose={onClose}>
      {day ? (
        <AddForm date={day.date} meta={day.meta} onAdded={onAdded} onFoodRemoved={onFoodRemoved} />
      ) : error ? (
        <div role="alert" className="flex flex-col items-start gap-4 px-1 pb-2">
          <p>
            Gün açılamadı. <ErrorMessage error={error} reading />
          </p>
          <Button secondary className="" onClick={onRetry}>
            Yeniden dene
          </Button>
        </div>
      ) : (
        <p role="status" className="px-1 pb-2 text-muted">
          Yükleniyor…
        </p>
      )}
    </Dialog>
  );
}

function AddForm(props: Props) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Food | "free">();
  return (
    <>
      <Segmented
        label="Nereden eklenecek?"
        hideLabel
        options={{ library: "Kütüphaneden", free: "Serbest kayıt" }}
        value={chosen === "free" ? "free" : "library"}
        onChange={(mode) => setChosen(mode === "free" ? "free" : undefined)}
      />
      {chosen === "free" ? (
        <FreeForm {...props} name={query.trim()} />
      ) : chosen ? (
        <FoodForm {...props} food={chosen} onBack={() => setChosen(undefined)} />
      ) : (
        <Library meta={props.meta} query={query} onQuery={setQuery} onPick={setChosen} />
      )}
    </>
  );
}

type LibraryProps = { meta: Meta; query: string; onQuery: (query: string) => void; onPick: (food: Food) => void };

/** Kütüphane: arama kutusu ve yiyecek satırları. Boş aramada son ve sık kullanılanlar başta gelir (sunucunun sırası). */
function Library({ meta, query, onQuery, onPick }: LibraryProps) {
  const [result, setResult] = useState<{ foods: Food[]; total: number }>();
  const [error, setError] = useState<ApiError>();
  const input = useRef<HTMLDivElement>(null);
  const lead = leadOf(meta.nutrients);

  useEffect(() => input.current?.querySelector("input")?.focus(), []);
  useEffect(() => {
    let current = true;
    const search = setTimeout(
      () => {
        void searchLibrary(query).then(
          (found) => {
            if (!current) return;
            setResult(found);
            setError(undefined);
          },
          (failure) => current && setError(failure),
        );
      },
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
          <ErrorMessage error={error} reading />
        </ErrorText>
      )}
      {result && result.foods.length > 0 && (
        <ul className={`divide-y divide-line ${cardClass}`}>
          {result.foods.map((food) => {
            const energy = lead && food.nutrients_per_100g[lead.key];
            const portion = food.default_portion_g && `porsiyon ${formatAmount(food.default_portion_g, "g")}`;
            const details = [food.brand, portion].filter(Boolean).join(", ");
            return (
              <li key={food.id}>
                <button
                  type="button"
                  onClick={() => onPick(food)}
                  className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-[18px] py-3 text-left -outline-offset-2"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">{food.name}</span>
                    {details && <span className="mt-0.5 block text-sm break-words text-muted">{details}</span>}
                  </span>
                  {lead && energy !== undefined && (
                    <span className="text-right whitespace-nowrap">
                      <span className="block text-[17px] leading-none type-strong tabular-nums">
                        {formatAmount(energy, lead.unit)}
                      </span>
                      <span className="text-xs text-muted">100 g’da</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {result && result.foods.length < result.total && (
        <p className="px-1 text-sm text-muted">
          {result.total} yiyeceğin ilk {result.foods.length} tanesi. Aramaya birkaç harf daha ekle.
        </p>
      )}
      {result?.total === 0 && (
        <p className="px-1 text-muted">
          {query.trim() === "" ? "Kütüphanede henüz yiyecek yok." : "Kütüphanede bulunamadı."} Serbest kayıtla kendin yazabilirsin.
        </p>
      )}
    </>
  );
}

const UNITS = { portions: "Porsiyon", grams: "Gram" };

function FoodForm({ food, date, meta, onAdded, onFoodRemoved, onBack }: Props & { food: Food; onBack: () => void }) {
  const portion = food.default_portion_g;
  const [unit, setUnit] = useState<keyof typeof UNITS>(portion === null ? "grams" : "portions");
  const [amounts, setAmounts] = useState({ portions: "1", grams: amountText(portion) });
  /** Sunucunun hatası gönderilen birimindir; öteki seçilince onun kutusunda durmaz. */
  const [sentUnit, setSentUnit] = useState(unit);
  const inPortions = unit === "portions";
  const [withShell, setWithShell] = useState(false);
  const [guessed, setGuessed] = useState(false);
  const [meal, setMeal] = useState<Entry["meal"]>(() => likelyMeal(meta));
  const { submit, busy, error } = useSubmit(async (entry: NewEntry, key) => onAdded(await addEntry(entry, key)));
  const server = problemsOf(error, ["grams", "portions", "grams_basis", "meal"], meta.nutrients);
  const removal = useSubmit(async (_body: null, key) => onFoodRemoved((await removeFood(food.id, key)).food));
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const at = (field: string) => unclear[field] ?? server.at(field);
  const form = useRef<HTMLFormElement>(null);

  const byTouch = useRef(true);
  // Hazır gelen miktar seçili durur: doğruysa dokunmadan kaydedilir, değilse üstüne yazılır. Birimi ok tuşuyla
  // değiştirenin odağı seçimde kalır.
  useEffect(() => {
    if (byTouch.current) form.current?.querySelector<HTMLInputElement>("input[inputmode]")?.select();
  }, [unit]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields({ [unit]: amounts[unit] });
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    setSentUnit(unit);
    const entry = {
      food_id: food.id,
      [unit]: parseAmount(amounts[unit]),
      ...(!inPortions && withShell && { grams_basis: "with_shell" as const }),
      meal,
      source: food.source,
      confidence: guessed ? ("low" as const) : confidenceOf(food),
    };
    void submit(entry, (content) => ({ ...content, eaten_at: timeFor(date, meta) }));
  }

  return (
    <form ref={form} onSubmit={save} noValidate className="flex flex-col gap-5">
      <GeneralProblems problems={[...server.general, ...problemsOf(removal.error, [], meta.nutrients).general]} />
      <Picked food={food} meta={meta} onBack={onBack} />
      <div className="flex flex-col gap-2.5">
        {portion !== null && (
          <div onPointerDown={() => (byTouch.current = true)} onKeyDown={() => (byTouch.current = false)}>
            <Segmented label="Miktar neyle?" hideLabel options={UNITS} value={unit} onChange={setUnit} />
          </div>
        )}
        <AmountField
          label={UNITS[unit]}
          unit={inPortions ? undefined : "g"}
          // Birim değişince pencere sıçramasın diye iki seçimde de durur.
          hint={portion !== null && `1 porsiyon ${formatAmount(portion, "g")}`}
          enterKeyHint="done"
          value={amounts[unit]}
          onChange={(text) => setAmounts({ ...amounts, [unit]: text })}
          error={unclear[unit] ?? (sentUnit === unit ? (server.at(unit) ?? server.at("grams")) : undefined)}
        />
      </div>
      {food.edible_ratio !== null && (
        // Porsiyon zaten yenen kısımdır, soru yalnızca gramdadır; yeri durur ki alttakiler ve pencere oynamasın.
        <div className={inPortions ? "invisible" : undefined}>
          <Check
            label="Kabuğuyla tarttım"
            hint={`Yenen kısmı ${formatPercent(Number((food.edible_ratio * 100).toPrecision(12)))}; gerisi sayılmaz`}
            checked={withShell}
            onChange={setWithShell}
            error={at("grams_basis")}
          />
        </div>
      )}
      <MealChoice value={meal} onChange={setMeal} error={at("meal")} />
      <Check label={inPortions ? "Miktarı tahmin ettim" : "Gramı tahmin ettim"} checked={guessed} onChange={setGuessed} />
      <Button type="submit" disabled={busy || removal.busy}>
        {busy ? "Kaydediliyor…" : "Kaydet"}
      </Button>
      <RemoveRow hint="Eski kayıtların durur." disabled={busy || removal.busy} onRemove={() => removal.submit(null, () => null)}>
        {removal.busy ? "Çıkarılıyor…" : "Kütüphaneden çıkar"}
      </RemoveRow>
    </form>
  );
}

/**
 * Seçilen yiyecek: adı ve 100 gramdaki kalorisiyle proteini, kütüphanedeki haliyle. Site çarpma yapmaz; kaydın
 * kendi değerleri kaydedilince sunucudan gelir.
 */
function Picked({ food, meta, onBack }: { food: Food; meta: Meta; onBack: () => void }) {
  const shown = meta.nutrients
    .filter(({ group }) => group === leadOf(meta.nutrients)?.group)
    .slice(0, 2)
    .flatMap(({ key, name, unit }, index) => {
      const value = food.nutrients_per_100g[key];
      // Öne çıkan besin (kalori) birimiyle anlaşılır; ötekinin adı yazılır: "165 kcal, 31 g protein".
      return value === undefined ? [] : [`${formatAmount(value, unit)}${index === 0 ? "" : ` ${name.toLocaleLowerCase("tr")}`}`];
    });
  return (
    <div className={`${cardClass} flex items-start justify-between gap-3 px-[18px] py-4`}>
      <div className="min-w-0">
        <p className="text-lg font-bold break-words">{food.name}</p>
        {shown.length > 0 && <p className="mt-0.5 text-muted">100 g’da {shown.join(", ")}</p>}
      </div>
      <button type="button" onClick={onBack} className={`-my-1 min-h-12 shrink-0 ${linkClass}`}>
        Değiştir
      </button>
    </div>
  );
}

/** Değerlerin nereden geldiği sorulur, çünkü yalnızca kullanıcı bilir. Kaynak ve güven bundan çıkar. */
const ORIGINS = {
  guess: { label: "Tahmin", source: "general_estimate", confidence: "low" },
  label: { label: "Etiketten", source: "label", confidence: "high" },
} as const;

function FreeForm({ name: initialName, date, meta, onAdded }: Props & { name: string }) {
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
      <p className="px-1 text-sm text-muted">
        Aşağıya yenen miktarın toplam değerlerini yaz. Bilmediğini boş bırak; olmadığını bildiğine 0 yaz (kahvede
        protein, takviyede kalori), yoksa gün eksik veri gösterir.
      </p>
      <NutrientFields nutrients={meta.nutrients} values={values} onChange={setValues} errorAt={at} />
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
    </form>
  );
}
