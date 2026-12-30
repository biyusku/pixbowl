import { type ComponentProps, type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { PAGE } from "../server/http/pages.ts";
import type { ApiError } from "./api.ts";
import { generalProblemText, problemText } from "./messages.ts";
import { ChevronDownIcon, CloseIcon } from "./icons.tsx";
import { ErrorText, inputClass, IconButton } from "./ui.tsx";

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** İçinde sonradan soru çıkan pencere. Baştan onun da sığacağı boyda açılır: alttan tutunan pencere uzarsa kutular yukarı kayardı. */
  roomy?: boolean;
};

/**
 * Alttan açılan pencere: zemin renginde, üst köşeleri 26, üstünde tutamak; arkadaki sayfa kararır. Başlığı
 * gösteri yazısıyla, sağında kapatma düğmesi. Tarayıcının kipli penceresidir: odak içine girer, içeride
 * kalır, Escape kapatır ve kapanınca odak açan düğmeye döner. Uzun içerik pencerenin içinde kayar.
 */
export function Dialog({ title, onClose, children, roomy }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // İçindeki formun odağı koyan etkisinden önce açılmalı, yoksa tarayıcı odağı ilk düğmeye verir.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={(event) => event.target === dialog.current && !dialog.current.open && onClose()}
      className={`mx-auto mt-auto mb-0 max-h-[94dvh] ${roomy ? "min-h-[min(94dvh,60.25rem)]" : ""} w-full max-w-md overflow-y-auto overscroll-contain rounded-t-sheet bg-paper text-ink shadow-warm transition-[translate] duration-200 backdrop:bg-scrim starting:open:translate-y-10`}
    >
      <div className="flex flex-col gap-3.5 px-4 pt-2.5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div aria-hidden className="mx-auto h-[5px] w-11 rounded-full bg-line" />
        <div className="flex items-center justify-between gap-4 pl-1">
          <h2 id={titleId} className="min-w-0 type-display text-sheet text-balance break-words">
            {title}
          </h2>
          <div className="-mr-2">
            <IconButton label="Kapat" onClick={onClose}>
              <CloseIcon />
            </IconButton>
          </div>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Alanın adı: gövde yazısıyla, cümle düzeninde. */
const nameClass = "text-[15px] font-semibold text-muted";

type NutrientNames = Parameters<typeof generalProblemText>[1];

/**
 * Hatanın kutulara dağılımı. İletiler insan içindir (messages.ts). `fields`'ta olmayan alanın iletisi
 * formun başında, alanın adıyla görünür, kaybolmaz.
 */
export function problemsOf(error: ApiError | undefined, fields: string[], nutrients: NutrientNames = []) {
  const problems = error?.problems ?? [];
  const at = (field: string) => {
    const found = problems.find((problem) => problem.field === field);
    return found && problemText(found);
  };
  const others = problems.filter(({ field }) => !fields.includes(field)).map((problem) => generalProblemText(problem, nutrients));
  return { at, general: error && problems.length === 0 ? [failureText(error)] : others };
}

/**
 * Formu olmayan yerde (gün açılamadı, arama, geri al) hatanın okunur hali. `reading`: yalnızca okuyan istek;
 * kullanıcının yazdığı bir şey yoktur, "yazdıkların duruyor" denmez.
 */
export function ErrorMessage({ error, nutrients = [], reading = false }: { error: ApiError; nutrients?: NutrientNames; reading?: boolean }) {
  const { general } = reading && (error.status === 0 || error.status === 429) ? { general: [error.message] } : problemsOf(error, [], nutrients);
  return (
    <>
      {general.map((text, index) => (
        <span key={index} className="block">
          {text}
        </span>
      ))}
    </>
  );
}

function failureText({ status, message }: ApiError): ReactNode {
  if (status === 0) return `${message} Yazdıkların duruyor; aynı haliyle yeniden gönderirsen iki kez kaydedilmez.`;
  if (status === 429) return `${message} Yazdıkların duruyor.`;
  if (status !== 401) return message;
  return (
    <>
      Oturumun kapanmış. Yazdıkların duruyor:{" "}
      <a href={PAGE.signIn} target="_blank" rel="noreferrer" className="underline">
        yeni sekmede giriş yap
      </a>
      , sonra buradan yeniden gönder.
    </>
  );
}

export function GeneralProblems({ problems }: { problems: ReactNode[] }) {
  if (problems.length === 0) return null;
  return (
    <ErrorText>
      {problems.map((problem, index) => (
        <span key={index} className="block">
          {problem}
        </span>
      ))}
    </ErrorText>
  );
}

type FieldProps = Omit<ComponentProps<"input">, "value" | "onChange"> & {
  label: string;
  unit?: string;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange: (value: string) => void;
};

/** Etiketi, birimi ve hatasıyla tek kutu. Sunucunun hatası geldiğinde kutuyla ilişkisi ekran okuyucuya da söylenir. */
export function Field({ label, unit, hint, error, onChange, ...props }: FieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={`${nameClass} px-1`}>
        {label}
      </label>
      <div className="relative">
        <input
          autoComplete="off"
          {...props}
          id={id}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={error || hint ? `${id}-not` : undefined}
          className={`${inputClass} ${unit ? (unit.length > 3 ? "pr-20" : "pr-12") : ""} placeholder:text-muted aria-invalid:border-over`}
        />
        {unit && (
          <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-sm font-semibold text-muted">
            {unit}
          </span>
        )}
      </div>
      {(error || hint) && (
        <p id={`${id}-not`} className={`px-1 text-sm ${error ? "font-semibold text-over" : "text-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

/** Yan yana duran küçük kutu: adı içinde üstte, sayısı ve birimi altında. Hatasını satırın altında sayfa yazar. */
export function BoxField({ label, unit, error, onChange, ...props }: Omit<FieldProps, "hint">) {
  const id = useId();
  return (
    <label
      className={`block cursor-text rounded-field border-[1.5px] bg-card px-3.5 pt-[11px] pb-2.5 outline-offset-2 has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid ${error ? "border-over" : "border-line"}`}
    >
      <span className="block text-sm leading-snug text-muted">{label}</span>
      <span className="mt-0.5 flex items-baseline gap-1">
        <input
          autoComplete="off"
          {...props}
          onChange={(event) => onChange(event.target.value)}
          aria-label={unit ? `${label}, ${unit}` : label}
          aria-invalid={error !== undefined}
          aria-describedby={error ? id : undefined}
          className="max-w-full min-w-[1ch] shrink bg-transparent type-strong text-[21px] field-sizing-content leading-snug tabular-nums focus-visible:outline-none"
        />
        {unit && <span className="text-[15px] text-muted">{unit}</span>}
      </span>
      {error && (
        <span id={id} className="sr-only">
          {error}
        </span>
      )}
    </label>
  );
}

/**
 * Miktar kutusu: tek sayılık ana kutu. Sayı gösteri yazısıyla, birimi yanında, etiketi kutunun içinde sağda;
 * 2 px mürekkep çerçeve. Kutu genişliği yazılan sayıya göre büyür; kutunun her yerine dokunmak odağı verir.
 */
export function AmountField({ label, hideLabel, unit, hint, error, onChange, ...props }: FieldProps & { /** Adı yalnızca ekran okuyucuya: pencerenin başlığı neyin miktarı olduğunu söylüyorsa. */ hideLabel?: boolean }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      {/* Kutunun her yeri sayıya götürür; adı yalnızca etikettir, birim ada katılmaz. */}
      <div
        onClick={() => input.current?.focus()}
        className={`flex min-h-20 cursor-text items-baseline gap-2 rounded-field border-2 bg-card px-[18px] py-3.5 outline-offset-2 has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid ${error ? "border-over" : "border-ink"}`}
      >
        <input
          autoComplete="off"
          inputMode="decimal"
          {...props}
          ref={input}
          id={id}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={error || hint ? `${id}-not` : undefined}
          className="field-sizing-content min-w-[2ch] max-w-full bg-transparent type-display text-amount tabular-nums focus-visible:outline-none"
        />
        {unit && <span className="type-display text-lg">{unit}</span>}
        <label htmlFor={id} className={hideLabel ? "sr-only" : `ml-auto cursor-text self-center ${nameClass}`}>
          {label}
        </label>
      </div>
      {(error || hint) && (
        <p id={`${id}-not`} className={`px-1 text-sm ${error ? "font-semibold text-over" : "text-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

type ChoiceProps<Value extends string> = {
  label: string;
  options: Record<Value, string>;
  value: Value;
  error?: string;
  onChange: (value: Value) => void;
};

/** Seçimin adı. Hiçbir seçenek seçili değilse bunu söyler: boş alan boş olduğunu gösterir. */
function Legend({ hidden, chosen, children }: { hidden?: boolean; chosen: boolean; children: ReactNode }) {
  return (
    <legend className={hidden ? "sr-only" : `mb-2 px-1 ${nameClass}`}>
      {children}
      {!chosen && <span className="font-medium"> (seçilmedi)</span>}
    </legend>
  );
}

type SegmentedProps<Value extends string> = Omit<ChoiceProps<Value>, "error" | "value"> & {
  /** Henüz seçilmediyse yok; adın altında seçilmediği yazar. */
  value: Value | undefined;
  /** Seçimin adı görünmesin, yalnızca ekran okuyucuya söylensin: pencerenin üstündeki kip seçimi gibi. */
  hideLabel?: boolean;
};

/**
 * İkili seçim: çizgili kutunun içinde eşit parçalar, seçili olan mürekkep dolgulu. Radyo düğmeleridir;
 * ok tuşlarıyla gezilir, ekran okuyucu kaçıncı seçenek olduğunu söyler.
 */
export function Segmented<Value extends string>({ label, hideLabel, options, value, onChange }: SegmentedProps<Value>) {
  const name = useId();
  const entries = Object.entries(options) as [Value, string][];
  return (
    <fieldset>
      <Legend hidden={hideLabel} chosen={value !== undefined}>{label}</Legend>
      <div
        // Eşit genişlik; yazı büyütülünce sığmayan seçenek üst üste binmez, alt satıra iner.
        className="flex flex-wrap gap-1 rounded-control border-[1.5px] border-line bg-card p-1"
      >
        {entries.map(([option, text]) => (
          <label
            key={option}
            className="flex min-h-12 min-w-max flex-1 cursor-pointer items-center justify-center rounded-[10px] px-2 text-center type-strong text-muted outline-offset-2 has-checked:bg-ink has-checked:text-paper has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid"
          >
            <input
              type="radio"
              name={name}
              checked={option === value}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export type Tile = { text: string; icon: ReactNode; /** Kutucuğun zemini: adlı renklerden biri. */ color: string };

type TileChoiceProps<Value extends string> = Omit<ChoiceProps<Value>, "options"> & { options: Record<Value, Tile> };

/**
 * Seçim kutucukları: sık yapılan, dört beş seçenekli seçim (öğün gibi). Renkli kare kutucuk, mürekkep
 * çerçeve, krem simge, altında adı. Seçilenin çevresinde turuncu halka ve adı koyu yazılır; halka
 * zeminde 3:1'i tutsun diye vurgu yazısı rengindedir. Radyo düğmeleridir, ok tuşlarıyla gezilir.
 */
export function TileChoice<Value extends string>({ label, options, value, error, onChange }: TileChoiceProps<Value>) {
  const name = useId();
  const entries = Object.entries(options) as [Value, Tile][];
  return (
    <fieldset>
      <legend className={`mb-2 px-1 ${nameClass}`}>{label}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${entries.length}, minmax(0, 1fr))` }}>
        {entries.map(([option, { text, icon, color }]) => (
          <label
            key={option}
            data-tile
            className="group flex cursor-pointer flex-col items-center gap-1.5 rounded-control p-0.5 text-center text-[13px] leading-tight font-semibold break-words text-muted outline-offset-2 has-checked:text-ink has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid"
          >
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} className="sr-only" />
            <span
              className={`grid aspect-square w-full min-w-12 place-items-center rounded-control border-[2.5px] border-ink text-on-meal group-has-checked:shadow-[0_0_0_3px_var(--color-paper),0_0_0_6px_var(--color-ember-text)] ${color}`}
            >
              {icon}
            </span>
            {text}
          </label>
        ))}
      </div>
      {error && <p className="mt-2 px-1 text-sm font-semibold text-over">{error}</p>}
    </fieldset>
  );
}

type DescribedChoiceProps<Value extends string> = Omit<ChoiceProps<Value>, "options" | "value"> & {
  options: Record<Value, { name: string; meaning: string }>;
  /** Henüz seçilmediyse yok: anlamı okunmadan seçilmemesi gereken yerde ilk seçenek kendiliğinden seçilmez. */
  value: Value | undefined;
  hideLabel?: boolean;
};

/**
 * Açıklamalı seçim listesi: ne demek olduğu okunmadan seçilmemesi gereken seçenekler (hedef türü, hareket, amaç) alt
 * alta. Solda seçim işareti, adı kalın, altında açıklaması. Radyo düğmeleridir, ok tuşlarıyla gezilir.
 */
export function DescribedChoice<Value extends string>({ label, hideLabel, options, value, error, onChange }: DescribedChoiceProps<Value>) {
  const name = useId();
  const entries = Object.entries(options) as [Value, { name: string; meaning: string }][];
  return (
    <fieldset aria-describedby={error ? `${name}-not` : undefined}>
      <Legend hidden={hideLabel} chosen={value !== undefined}>{label}</Legend>
      <div className="grid gap-2">
        {entries.map(([option, { name: text, meaning }]) => (
          <label
            key={option}
            // Seçilenin çerçevesi kalınlaşır; içi kaymasın diye boşluğu o kadar azalır.
            className="group flex min-h-16 cursor-pointer items-center gap-3 rounded-control border-[1.5px] border-line bg-card px-4 py-2.5 outline-offset-2 has-checked:border-2 has-checked:border-ink has-checked:px-[15.5px] has-checked:py-[9.5px] has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid"
          >
            <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} className="sr-only" />
            <span
              aria-hidden
              className="size-5 shrink-0 rounded-full border-2 border-rest group-has-checked:border-[6px] group-has-checked:border-ember"
            />
            <span className="min-w-0">
              <span className="block leading-snug font-bold">{text}</span>
              <span className="block text-sm text-muted first-letter:uppercase">{meaning}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${name}-not`} className="mt-2 px-1 text-sm font-semibold text-over">
          {error}
        </p>
      )}
    </fieldset>
  );
}

type RowChoiceProps<Value extends string> = Omit<DescribedChoiceProps<Value>, "error" | "hideLabel">;

/** Açıklamalı seçimin sıkışık hali: tek kartta satır satır; solda işareti ve adı, sağda ne demek olduğu. Adı ekran okuyucuyadır. */
export function RowChoice<Value extends string>({ label, options, value, onChange }: RowChoiceProps<Value>) {
  const name = useId();
  const entries = Object.entries(options) as [Value, { name: string; meaning: string }][];
  return (
    <fieldset className="divide-y divide-line rounded-card border-[1.5px] border-line bg-card px-4">
      <legend className="sr-only">{label}</legend>
      {entries.map(([option, { name: text, meaning }]) => (
        <label
          key={option}
          className="group flex min-h-12 cursor-pointer items-center gap-3 py-1.5 outline-offset-2 has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid"
        >
          <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} className="sr-only" />
          <span aria-hidden className="size-5 shrink-0 rounded-full border-2 border-rest group-has-checked:border-[6px] group-has-checked:border-ember" />
          <span className="flex min-w-0 grow flex-wrap items-center gap-x-3">
            <span className="leading-tight font-bold">{text}</span>
            <span className="ml-auto text-right text-sm leading-tight text-muted first-letter:uppercase">{meaning}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

type SelectProps = { label: string; options: { value: string; text: string }[]; error?: string; value: string; onChange: (value: string) => void };

/** Açılır liste: seçenek çok ya da anlamı başka yerde okunuyorsa. Listeyi aygıt kendi biçiminde açar. */
export function Select({ label, options, error, value, onChange }: SelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={`${nameClass} px-1`}>
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={error ? `${id}-not` : undefined}
          className={`${inputClass} appearance-none pr-12 text-ellipsis aria-invalid:border-over`}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.text}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center">
          <ChevronDownIcon />
        </span>
      </div>
      {error && (
        <p id={`${id}-not`} className="px-1 text-sm font-semibold text-over">
          {error}
        </p>
      )}
    </div>
  );
}

/** Gün kutusu: etiketi solda, günü sağda, tek satırda. Biçimi tarayıcınındır; değeri "2026-12-19". */
export function DayField({ label, error, value, onChange }: Pick<FieldProps, "label" | "error" | "value" | "onChange">) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label
        className={`flex min-h-14 cursor-text items-center justify-between gap-3 rounded-field border-[1.5px] bg-card px-[18px] outline-offset-2 has-focus-visible:outline-[2.5px] has-focus-visible:outline-ink has-focus-visible:outline-solid ${error ? "border-over" : "border-line"}`}
      >
        <span className="text-muted">{label}</span>
        <input
          type="date"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={error ? id : undefined}
          className="min-h-12 bg-transparent text-right text-lg font-bold tabular-nums focus-visible:outline-none"
        />
      </label>
      {error && (
        <p id={id} className="px-1 text-sm font-semibold text-over">
          {error}
        </p>
      )}
    </div>
  );
}

type CheckProps = { label: string; hint?: string; /** Birkaç satırlık cümle: kutu ilk satırın yanında durur. */ statement?: boolean; error?: string; checked: boolean; onChange: (checked: boolean) => void };

export function Check({ label, hint, statement = false, error, checked, onChange }: CheckProps) {
  return (
    <div>
      <label className={`flex min-h-12 cursor-pointer ${statement ? "items-start gap-3.5 py-[15px]" : "items-center gap-3 px-1"}`}>
        {/* Kutu ve işaret üst üste; işaret yalnızca seçiliyken görünür, renksiz ekranda da çizgisi kalır. */}
        <span className="grid size-6 shrink-0">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => onChange(event.target.checked)}
            className="peer col-start-1 row-start-1 size-6 cursor-pointer appearance-none rounded-[7px] border-2 border-ink bg-card checked:bg-ink"
          />
          <svg
            viewBox="0 0 20 20"
            aria-hidden
            className="pointer-events-none col-start-1 row-start-1 m-auto hidden size-4 fill-none stroke-paper stroke-3 forced-colors:stroke-[CanvasText] [stroke-linecap:round] [stroke-linejoin:round] peer-checked:block"
          >
            <path d="m4.5 10.5 3.5 3.5 7.5-8" />
          </svg>
        </span>
        <span className={statement ? "" : "font-semibold"}>
          {label}
          {hint && <span className="block text-sm font-medium text-muted">{hint}</span>}
        </span>
      </label>
      {error && <p className="px-1 text-sm font-semibold text-over">{error}</p>}
    </div>
  );
}
