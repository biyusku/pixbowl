import type { ApiError, Meta, Warning } from "./api.ts";
import { ErrorMessage } from "./form.tsx";
import { formatDay } from "./format.ts";
import { CloseIcon } from "./icons.tsx";
import { warningText } from "./messages.ts";
import { Link } from "./router.tsx";
import { useSubmit } from "./use-submit.ts";

export type NoticeContent = {
  text: string;
  warnings?: Warning[];
  /** Kayıt görünen günde değil, bu günde. */
  movedTo?: string;
  /** Verilirse "Geri al" çıkar. */
  undo?: (key: string) => Promise<void>;
  /** Yazılamadı; nedeni metnin altında durur. */
  failure?: ApiError;
  /** Verilirse "Yeniden dene" çıkar. */
  retry?: () => void;
};

/** Son yazmanın sonucu. Kendiliğinden kaybolmaz: uyarı okunmadan gitmesin. */
type Props = NoticeContent & { today: string; nutrients: Meta["nutrients"]; onClose: () => void };

export function Notice({ text, warnings = [], movedTo, undo, failure, retry, today, nutrients, onClose }: Props) {
  const { submit, busy, error } = useSubmit(async (_body: null, key) => undo?.(key));
  // Koyu çubukta odak çerçevesi mürekkep olursa görünmez; zemin renginde çizilir.
  const control = "min-h-12 rounded-control font-semibold focus-visible:outline-paper";
  const action = `${control} shrink-0 border-[1.5px] border-paper px-4 disabled:opacity-60`;
  return (
    <div role="status" className="mx-3 mb-3 flex items-start gap-2 rounded-card bg-ink py-1.5 pr-1.5 pl-[18px] text-paper shadow-warm">
      <div className="min-w-0 grow py-2.5">
        <p className="font-bold break-words">{text}</p>
        {warnings.map((warning) => (
          <p key={warning.message} className="mt-1.5 text-sm">
            {warningText(warning, nutrients)}
          </p>
        ))}
        {failure && (
          <p className="mt-1.5 text-sm">
            <ErrorMessage error={failure} nutrients={nutrients} reading />
          </p>
        )}
        {error && (
          <p className="mt-1.5 text-sm">
            <ErrorMessage error={error} nutrients={nutrients} />
          </p>
        )}
        {movedTo && (
          <p className="mt-1.5 text-sm">
            Kayıt şu günde:{" "}
            <Link
              href={movedTo === today ? "/" : `/?gun=${movedTo}`}
              className="font-semibold underline decoration-2 underline-offset-4 focus-visible:outline-paper"
            >
              {formatDay(movedTo, today)}
            </Link>
          </p>
        )}
      </div>
      {undo && (
        <button type="button" disabled={busy} onClick={() => submit(null, () => null)} className={action}>
          Geri al
        </button>
      )}
      {retry && (
        <button type="button" onClick={retry} className={action}>
          Yeniden dene
        </button>
      )}
      <button type="button" aria-label="Kapat" onClick={onClose} className={`${control} grid w-12 shrink-0 place-items-center`}>
        <CloseIcon />
      </button>
    </div>
  );
}
