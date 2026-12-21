import { type ReactNode, useState } from "react";
import { type ApiError, type Entry, restoreEntry } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { addDays, formatDay } from "../format.ts";
import { leadOf } from "../labels.ts";
import { Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Button, cardClass, headerClass, iconButtonClass, linkClass, PageHeader, titleClass } from "../ui.tsx";
import { AddDialog } from "./add.tsx";
import { EditDialog } from "./edit.tsx";
import { EntryList } from "./entries.tsx";
import { Nutrients } from "./nutrients.tsx";
import { EmptyScene, Scene } from "./scene.tsx";
import { Notice, type NoticeContent } from "./notice.tsx";
import { type Day, useDay, type Written } from "./use-day.ts";

/** Adreste `gun` varsa o gün, yoksa bugün. Gün değişince sayfanın durumu baştan kurulur. */
export function Today() {
  const wanted = useAddress().searchParams.get("gun");
  return <DayPage key={wanted} wanted={wanted} />;
}

function DayPage({ wanted }: { wanted: string | null }) {
  const { day, error, reload, apply } = useDay(wanted);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Entry>();
  const [notice, setNotice] = useState<NoticeContent & { id: string }>();

  /** Sonucu sayfaya işler ve ne olduğunu söyler. Kayıt başka güne yazıldıysa listede görünmez, nerede olduğu yazılır. */
  function show(written: Written, text: string, { warnings, undo }: Pick<NoticeContent, "warnings" | "undo"> = {}) {
    apply(written);
    const elsewhere = written.entries.find((entry) => entry.deleted_at === null && entry.day !== day?.date);
    // Her bildirim kendi bileşenidir: "geri al"ın istek kimliği bir öncekinden kalmasın.
    setNotice({ id: crypto.randomUUID(), text, warnings, undo, movedTo: elsewhere?.day });
    // Bugün sayfası açıkken gün değişmiş olabilir.
    if (elsewhere && wanted === null) void reload();
  }

  // Adresteki gün geçersizse eklenecek gün yoktur; Ekle bugünün penceresini açar. Bağlantı hatasında gün bellidir.
  const isInvalidDay = !day && error?.status === 400;

  return (
    <Shell
      onAdd={isInvalidDay ? undefined : () => setAdding(true)}
      notice={
        notice && day && <Notice key={notice.id} {...notice} today={day.meta.today} nutrients={day.meta.nutrients} onClose={() => setNotice(undefined)} />
      }
    >
      {adding && (
        <AddDialog
          day={day}
          error={error}
          onRetry={reload}
          onClose={() => setAdding(false)}
          onAdded={(written) => {
            setAdding(false);
            show(written, `Eklendi: ${written.entries.map(({ name }) => name).join(", ")}`, written);
          }}
        />
      )}
      {editing && day && (
        <EditDialog
          entry={editing}
          meta={day.meta}
          onClose={() => setEditing(undefined)}
          onChanged={({ entry, warnings, day_summaries }) => {
            setEditing(undefined);
            show({ entries: [entry], day_summaries }, `Düzeltildi: ${entry.name}`, { warnings });
          }}
          onRemoved={({ entry, day_summaries }) => {
            setEditing(undefined);
            show({ entries: [entry], day_summaries }, `Silindi: ${entry.name}`, {
              undo: async (key) => {
                const restored = await restoreEntry(entry.id, key);
                show({ ...restored, entries: [restored.entry] }, `Geri alındı: ${entry.name}`);
              },
            });
          }}
        />
      )}
      {day ? (
        <DayContent day={day} error={error} onRetry={reload} onAdd={() => setAdding(true)} onOpen={setEditing} />
      ) : error ? (
        <Failed wanted={wanted} error={error} onRetry={reload} />
      ) : (
        <Loading />
      )}
    </Shell>
  );
}

const Retry = ({ onRetry }: { onRetry: () => void }) => (
  <Button secondary className="" onClick={onRetry}>
    Yeniden dene
  </Button>
);

type DayContentProps = { day: Day; error: ApiError | undefined; onRetry: () => void; onAdd: () => void; onOpen: (entry: Entry) => void };

function DayContent({ day, error, onRetry, onAdd, onOpen }: DayContentProps) {
  const { summary, entries, meta } = day;
  const lead = leadOf(summary.nutrients);
  return (
    <>
      <DayHeader day={day} />
      <div className="mt-2.5 flex flex-col gap-7">
        {error && (
          <div role="alert" className={`${cardClass} flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-[18px] py-4`}>
            <p className="min-w-0 flex-1 basis-56">
              Tazelenemedi, görünen veri eski olabilir. <ErrorMessage error={error} nutrients={meta.nutrients} reading />
            </p>
            <Retry onRetry={onRetry} />
          </div>
        )}
        {summary.entry_count === 0 ? (
          <EmptyScene onAdd={onAdd} />
        ) : (
          <>
            <Scene summary={summary} />
            <Nutrients summary={summary} />
            {lead && <EntryList entries={entries} summary={summary} lead={lead} onOpen={onOpen} />}
          </>
        )}
      </div>
    </>
  );
}

/** Gün hiç açılamadı: adreste yazan gün geçersiz ya da sunucuya ulaşılamıyor. */
function Failed({ wanted, error, onRetry }: { wanted: string | null; error: ApiError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-2.5">
      <PageHeader title="Gün açılamadı" />
      <div className={`${cardClass} flex flex-col items-start gap-4 px-[18px] py-5`}>
        <p>
          {wanted !== null && `Adresteki gün: ${wanted}. `}
          <ErrorMessage error={error} reading />
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Retry onRetry={onRetry} />
          {wanted !== null && (
            <Link href="/" className={linkClass}>
              Bugüne dön
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Sayfa başlığı: günün adı, altında tarihi; sağda önceki ve sonraki gün. Bugünden başka bir günde ad "Dün", "Yarın"
 * ya da haftanın günüdür ve tarihin yanında "Bugüne dön" durur.
 */
function DayHeader({ day: { date, meta } }: { day: Day }) {
  return (
    <header className={headerClass}>
      <div className="min-w-0">
        <h1 className={titleClass}>{dayName(date, meta.today)}</h1>
        <p className="mt-[5px] flex flex-wrap items-center gap-x-3.5 text-sm leading-tight text-muted">
          {formatDay(date, meta.today)}
          {date !== meta.today && (
            <Link href="/" className="-my-4 inline-flex min-h-12 items-center font-semibold text-ember-text underline decoration-2 underline-offset-4">
              Bugüne dön
            </Link>
          )}
        </p>
      </div>
      <div className="-mr-2 flex shrink-0">
        <DayLink date={addDays(date, -1)} today={meta.today} label="Önceki gün">
          <PreviousIcon />
        </DayLink>
        <DayLink date={addDays(date, 1)} today={meta.today} label="Sonraki gün">
          <NextIcon />
        </DayLink>
      </div>
    </header>
  );
}

/** Başlıktaki ad: bugün, dün, yarın ya da haftanın günü. Hangi günün bugün olduğu sunucudan gelir. */
function dayName(date: string, today: string): string {
  if (date === today) return "Bugün";
  if (date === addDays(today, -1)) return "Dün";
  if (date === addDays(today, 1)) return "Yarın";
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", weekday: "long" }).format(new Date(`${date}T00:00:00Z`));
}

function DayLink({ date, today, label, children }: { date: string; today: string; label: string; children: ReactNode }) {
  return (
    <Link href={date === today ? "/" : `/?gun=${date}`} aria-label={label} className={iconButtonClass}>
      {children}
    </Link>
  );
}

/** Yükleniyor: sayfanın iskeleti, aynı yerlerde aynı biçimler. Kendiliğinden oynayan hareket yoktur. */
function Loading() {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Yükleniyor
      </p>
      <div aria-hidden className="flex min-h-13 flex-col justify-center gap-2 pl-1">
        <div className="h-6 w-28 rounded-control bg-track" />
        <div className="h-3 w-36 rounded-full bg-track" />
      </div>
      <div aria-hidden className="mt-2.5 h-[200px] rounded-scene bg-track" />
      <div aria-hidden className="mt-7 h-44 rounded-card bg-track" />
    </div>
  );
}
