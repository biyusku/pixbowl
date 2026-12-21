import type { Meta, Warning } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { formatDay } from "../format.ts";
import { warningText } from "../messages.ts";
import { Link } from "../router.tsx";
import { linkClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";

export type NoticeContent = {
  text: string;
  warnings?: Warning[];
  /** Kayıt görünen günde değil, bu günde. */
  movedTo?: string;
  /** Verilirse "Geri al" çıkar. */
  undo?: (key: string) => Promise<void>;
};

/** Son yazmanın sonucu. Kendiliğinden kaybolmaz: uyarı okunmadan gitmesin. */
type Props = NoticeContent & { today: string; nutrients: Meta["nutrients"]; onClose: () => void };

export function Notice({ text, warnings = [], movedTo, undo, today, nutrients, onClose }: Props) {
  const { submit, busy, error } = useSubmit(async (_body: null, key) => undo?.(key));
  return (
    <div role="status" className="mx-3 mb-3 flex items-start gap-3 rounded-2xl bg-ink px-4 py-2 text-paper shadow-lg">
      <div className="grow py-2">
        <p className="font-semibold">{text}</p>
        {warnings.map((warning) => (
          <p key={warning.message} className="mt-1">
            {warningText(warning, nutrients)}
          </p>
        ))}
        {error && (
          <p className="mt-1">
            <ErrorMessage error={error} nutrients={nutrients} />
          </p>
        )}
        {movedTo && (
          <p className="mt-1">
            Kayıt şu günde:{" "}
            <Link href={movedTo === today ? "/" : `/?gun=${movedTo}`} className="font-semibold underline underline-offset-4">
              {formatDay(movedTo, today)}
            </Link>
          </p>
        )}
      </div>
      {undo && (
        <button
          type="button"
          disabled={busy}
          onClick={() => submit(null, () => null)}
          className={`min-h-10 ${linkClass} text-paper!`}
        >
          Geri al
        </button>
      )}
      <button type="button" onClick={onClose} className={`min-h-10 ${linkClass} text-paper!`}>
        Kapat
      </button>
    </div>
  );
}
