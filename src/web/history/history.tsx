import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import type { Change } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { ACTION_ICONS } from "../icons.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { Shell } from "../shell.tsx";
import { type Back, cardClass, PageHeader, SectionHeading } from "../ui.tsx";
import { ChangeDialog } from "./change-dialog.tsx";
import { dayHeading, iconOf, sentenceOf, titleOf } from "./texts.ts";
import { type Changes, useHistory } from "./use-history.ts";

const TO_ACCOUNT: Back = { href: PAGE.account, label: "Hesap’a dön" };

/** Geçmiş: ne değişti, kim yaptı. En yenisi başta, güne göre kartlarda; satır ayrıntı penceresini açar. Salt okunurdur. */
export function HistoryPage() {
  const list = useRef<HTMLDivElement>(null);
  const place = usePlace(list);
  const { data, error, reload, older, showOlder } = useHistory(place.measure);
  place.useKeep([data, error]);
  const [open, setOpen] = useState<Change>();

  // Liste bitince düğme kaybolur; odak boşa düşmesin, eklenen ilk satıra geçsin.
  const next = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (next.current !== undefined) rowOf(list.current, next.current)?.focus({ preventScroll: true });
    next.current = undefined;
  }, [data]);

  return (
    <Shell>
      {open && data && <ChangeDialog change={open} nutrients={data.meta.nutrients} today={data.today} onClose={() => setOpen(undefined)} />}
      {!data && error ? (
        <Failed title="Geçmiş açılamadı" back={TO_ACCOUNT} error={error} onRetry={reload} />
      ) : (
        <>
          <PageHeader title="Geçmiş" back={TO_ACCOUNT} />
          {/* Tarayıcının kendi kaydırma tutması kapalıdır: her tarayıcıda yoktur, olanda iki kez kaydırılırdı. */}
          <div ref={list} className="mt-2.5 flex flex-col gap-7 [overflow-anchor:none]">
            {data && error && <StaleNotice error={error} onRetry={reload} />}
            {!data ? (
              <Loading header={false} />
            ) : data.changes.length === 0 ? (
              <p className={`${cardClass} px-[18px] py-5`}>Henüz bir değişiklik yok.</p>
            ) : (
              <Days data={data} onOpen={setOpen} />
            )}
            {data && data.next !== null && (
              <div className="-mt-3 flex flex-col items-center gap-1 text-center">
                {older.error && (
                  <p role="alert" className="px-1">
                    Daha eskiler okunamadı. <ErrorMessage error={older.error} reading />
                  </p>
                )}
                <button type="button" aria-disabled={older.busy} onClick={() => showOlder((first) => (next.current = first))} className="min-h-12 rounded-control px-4 font-bold text-ember-text">
                  {older.busy ? "Yükleniyor…" : "Daha eskiler"}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </Shell>
  );
}

function Days({ data: { changes, today, meta }, onOpen }: { data: Changes; onOpen: (change: Change) => void }) {
  const days = [...new Set(changes.map(({ day }) => day))];
  return days.map((day) => (
    <section key={day} aria-labelledby={`gun-${day}`} className="flex flex-col gap-[11px]">
      <SectionHeading id={`gun-${day}`}>{dayHeading(day, today)}</SectionHeading>
      <ul className={`${cardClass} divide-y divide-line px-4 py-1`}>
        {changes
          .filter((change) => change.day === day)
          .map((change) => (
            <li key={change.id}>
              <button
                type="button"
                aria-haspopup="dialog"
                data-change={change.id}
                onClick={() => onOpen(change)}
                className="grid min-h-15 w-full grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-3 py-[9px] text-left"
              >
                <span className="text-muted">{ACTION_ICONS[iconOf(change)]}</span>
                <span className="min-w-0 break-words">
                  <span className="block leading-tight font-bold">{titleOf(change)}</span>
                  <span className="mt-0.5 block text-sm leading-[1.3] text-muted">{sentenceOf(change, meta.nutrients, today)}</span>
                </span>
                <time dateTime={change.at} className="self-start text-sm text-muted tabular-nums">
                  {change.time}
                </time>
              </button>
            </li>
          ))}
      </ul>
    </section>
  ));
}

const rowOf = (list: HTMLElement | null, id: number | string) => list?.querySelector<HTMLElement>(`[data-change="${id}"]`);

/**
 * Tazelenen listenin başına satır gelince kullanıcının okuduğu yer kaymasın: yanıt gelince görünen ilk satırın yeri
 * ölçülür, liste çizilince sayfa o satır aynı yerde kalacak kadar kaydırılır. Sayfanın en başındaysa yeni satır görünür.
 */
function usePlace(list: { current: HTMLElement | null }) {
  const seen = useRef<{ id: string; top: number }>(undefined);
  const measure = useCallback(() => {
    const row = [...(list.current?.querySelectorAll<HTMLElement>("[data-change]") ?? [])].find((item) => item.getBoundingClientRect().bottom > 0);
    seen.current = scrollY > 0 && row ? { id: row.dataset.change!, top: row.getBoundingClientRect().top } : undefined;
  }, [list]);
  const useKeep = (shown: unknown[]) =>
    useLayoutEffect(() => {
      const row = seen.current && rowOf(list.current, seen.current.id);
      if (row) scrollBy(0, row.getBoundingClientRect().top - seen.current!.top);
      seen.current = undefined;
    }, shown);
  return { measure, useKeep };
}
