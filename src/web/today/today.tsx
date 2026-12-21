import { type ReactNode, useState } from "react";
import { type Entry, restoreEntry } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { addDays, formatDay, formatPercent } from "../format.ts";
import { leadOf } from "../labels.ts";
import { Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Button, cardClass, linkClass, squareClass, titleClass } from "../ui.tsx";
import { AddDialog } from "./add.tsx";
import { EditDialog } from "./edit.tsx";
import { EntryList } from "./entries.tsx";
import { AllNutrients, Attention, Headline } from "./nutrients.tsx";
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
  const retry = (
    <Button secondary className="" onClick={reload}>
      Yeniden dene
    </Button>
  );

  if (!day) {
    return (
      <Shell>
        {error ? (
          <div role="alert" className="flex flex-col items-start gap-4 pt-2">
            <h1 className={titleClass}>Gün açılamadı</h1>
            <p>
              {wanted !== null && `Adresteki gün: ${wanted}. `}
              <ErrorMessage error={error} />
            </p>
            <div className="flex items-center gap-4">
              {retry}
              {wanted !== null && (
                <Link href="/" className={linkClass}>
                  Bugüne dön
                </Link>
              )}
            </div>
          </div>
        ) : (
          <Loading />
        )}
      </Shell>
    );
  }

  const { date, summary, entries, meta } = day;
  const lead = leadOf(summary.nutrients);

  /** Sonucu sayfaya işler ve ne olduğunu söyler. Kayıt başka güne yazıldıysa listede görünmez, nerede olduğu yazılır. */
  function show(written: Written, text: string, { warnings, undo }: Pick<NoticeContent, "warnings" | "undo"> = {}) {
    apply(written);
    const elsewhere = written.entries.find((entry) => entry.deleted_at === null && entry.day !== date);
    // Her bildirim kendi bileşenidir: "geri al"ın istek kimliği bir öncekinden kalmasın.
    setNotice({ id: crypto.randomUUID(), text, warnings, undo, movedTo: elsewhere?.day });
    // Bugün sayfası açıkken gün değişmiş olabilir.
    if (elsewhere && wanted === null) void reload();
  }

  return (
    <Shell
      action={
        <Button className="px-6" onClick={() => setAdding(true)}>
          Ekle
        </Button>
      }
      notice={notice && <Notice key={notice.id} {...notice} today={meta.today} nutrients={meta.nutrients} onClose={() => setNotice(undefined)} />}
    >
      {adding && (
        <AddDialog
          date={date}
          meta={meta}
          onClose={() => setAdding(false)}
          onAdded={(written) => {
            setAdding(false);
            show(written, `Eklendi: ${written.entries.map(({ name }) => name).join(", ")}`, written);
          }}
        />
      )}
      {editing && (
        <EditDialog
          entry={editing}
          meta={meta}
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
      <div className="flex flex-col gap-6">
        <DayHeader day={day} />
        {error && (
          <div role="alert" className={`${cardClass} flex items-center justify-between gap-3 p-3`}>
            <p>
              Tazelenemedi, görünen veri eski olabilir. <ErrorMessage error={error} nutrients={meta.nutrients} />
            </p>
            {retry}
          </div>
        )}
        {summary.entry_count === 0 ? (
          <p className="py-10 text-lg text-muted">Bu günde kayıt yok. Kayıt eklenince toplamlar ve eksikler burada görünür.</p>
        ) : (
          <>
            <Headline summary={summary} />
            <Attention summary={summary} />
            {lead && (
              <EntryList
                entries={entries}
                label={`${summary.entry_count} kayıt, ${summary.meals.length} öğün`}
                lead={lead}
                timeZone={meta.time_zone}
                onOpen={setEditing}
              />
            )}
            {entries.length < summary.entry_count && (
              <p className="text-sm text-muted">
                {summary.entry_count} kaydın ilk {entries.length} tanesi gösteriliyor; toplamlar hepsini kapsar.
              </p>
            )}
            <AllNutrients summary={summary} />
          </>
        )}
      </div>
    </Shell>
  );
}

function DayHeader({ day: { date, meta, summary } }: { day: Day }) {
  const isToday = date === meta.today;
  const { percent } = summary.low_confidence_energy;
  const status = [
    summary.entry_count > 0 && `${summary.entry_count} kayıt`,
    percent !== null && percent > 0 && `kalorinin ${formatPercent(percent)} kadarı tahmin`,
  ].filter(Boolean);
  return (
    <header>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className={titleClass}>{isToday ? "Bugün" : formatDay(date, meta.today)}</h1>
          {isToday ? (
            <p className="text-muted">{formatDay(date, meta.today)}</p>
          ) : (
            <Link href="/" className={linkClass}>
              Bugüne dön
            </Link>
          )}
        </div>
        <div className="flex gap-2">
          <DayLink date={addDays(date, -1)} today={meta.today} label="Önceki gün">
            <PreviousIcon />
          </DayLink>
          <DayLink date={addDays(date, 1)} today={meta.today} label="Sonraki gün">
            <NextIcon />
          </DayLink>
        </div>
      </div>
      {status.length > 0 && <p className="mt-1">{status.join(", ")}</p>}
    </header>
  );
}

function DayLink({ date, today, label, children }: { date: string; today: string; label: string; children: ReactNode }) {
  return (
    <Link href={date === today ? "/" : `/?gun=${date}`} aria-label={label} className={squareClass}>
      {children}
    </Link>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6 pt-2">
      <p className="sr-only" role="status">
        Yükleniyor
      </p>
      {["h-9 w-40", "h-16 w-56", "h-28", "h-40"].map((size) => (
        <div key={size} className={`rounded-xl bg-track ${size}`} />
      ))}
    </div>
  );
}
