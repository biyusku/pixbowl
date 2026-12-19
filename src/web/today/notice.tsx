import type { Warning } from "../api.ts";
import { formatDay } from "../format.ts";
import { Link } from "../router.tsx";
import { linkClass } from "../ui.tsx";

export type NoticeContent = {
  text: string;
  warnings?: Warning[];
  /** Kayıt görünen günde değil, bu günde. */
  movedTo?: string;
};

/** Son yazmanın sonucu. Kendiliğinden kaybolmaz: uyarı okunmadan gitmesin. */
export function Notice({ text, warnings = [], movedTo, today, onClose }: NoticeContent & { today: string; onClose: () => void }) {
  return (
    <div role="status" className="mx-3 mb-3 flex items-start gap-3 rounded-2xl bg-ink px-4 py-2 text-paper shadow-lg">
      <div className="grow py-2">
        <p className="font-semibold">{text}</p>
        {warnings.map(({ message }) => (
          <p key={message} className="mt-1">
            {message}
          </p>
        ))}
        {movedTo && (
          <p className="mt-1">
            Kayıt şu günde:{" "}
            <Link href={movedTo === today ? "/" : `/?gun=${movedTo}`} className="font-semibold underline underline-offset-4">
              {formatDay(movedTo, today)}
            </Link>
          </p>
        )}
      </div>
      <button type="button" onClick={onClose} className={`min-h-10 ${linkClass} text-paper!`}>
        Kapat
      </button>
    </div>
  );
}
