import { type ReactNode, useState } from "react";
import { type ApiError, type Entry, restoreEntry, restoreFood } from "../api.ts";
import { addDays, formatDay } from "../format.ts";
import { leadOf } from "../labels.ts";
import { Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Notice, type NoticeContent } from "../notice.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { hasTarget } from "../start/target-setup.tsx";
import { CalculateLink } from "../targets/calculate-link.tsx";
import { cardClass, headerClass, iconButtonClass, linkClass, titleClass, underlinedClass } from "../ui.tsx";
import { AddDialog } from "./add.tsx";
import { EditDialog } from "./edit.tsx";
import { EntryList } from "./entries.tsx";
import { Nutrients } from "./nutrients.tsx";
import { EmptyScene, Scene } from "./scene.tsx";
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

  /** Her bildirim kendi bileşenidir: "geri al"ın istek kimliği bir öncekinden kalmasın. */
  const say = (content: NoticeContent) => setNotice({ id: crypto.randomUUID(), ...content });

  /** Sonucu sayfaya işler ve ne olduğunu söyler. Kayıt başka güne yazıldıysa listede görünmez, nerede olduğu yazılır. */
  function show(written: Written, text: string, { warnings, undo }: Pick<NoticeContent, "warnings" | "undo"> = {}) {
    apply(written);
    const elsewhere = written.entries.find((entry) => entry.deleted_at === null && entry.day !== day?.date);
    say({ text, warnings, undo, movedTo: elsewhere?.day });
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
          onFoodRemoved={(food) => {
            setAdding(false);
            say({
              text: `Kütüphaneden çıkarıldı: ${food.name}`,
              undo: async (key) => {
                await restoreFood(food.id, key);
                say({ text: `Geri alındı: ${food.name}` });
              },
            });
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
        <Failed title="Gün açılamadı" lead={wanted !== null && `Adresteki gün: ${wanted}. `} error={error} onRetry={reload}>
          {wanted !== null && (
            <Link href="/" className={linkClass}>
              Bugüne dön
            </Link>
          )}
        </Failed>
      ) : (
        <Loading />
      )}
    </Shell>
  );
}

type DayContentProps = { day: Day; error: ApiError | undefined; onRetry: () => void; onAdd: () => void; onOpen: (entry: Entry) => void };

function DayContent({ day, error, onRetry, onAdd, onOpen }: DayContentProps) {
  const { summary, entries, meta } = day;
  const lead = leadOf(summary.nutrients);
  return (
    <>
      <DayHeader day={day} />
      <div className="mt-2.5 flex flex-col gap-7">
        {error && <StaleNotice error={error} nutrients={meta.nutrients} onRetry={onRetry} />}
        {!hasTarget(summary.nutrients) && (
          <div className={`${cardClass} order-1 px-4`}>
            <CalculateLink />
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
            <Link href="/" className={underlinedClass}>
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
