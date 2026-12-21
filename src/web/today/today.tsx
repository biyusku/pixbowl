import { type ReactNode, useState } from "react";
import { type Entry, restoreEntry } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { addDays, formatDay } from "../format.ts";
import { leadOf } from "../labels.ts";
import { Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Button, cardClass, labelClass, linkClass, squareClass, titleClass } from "../ui.tsx";
import { AddDialog } from "./add.tsx";
import { EditDialog } from "./edit.tsx";
import { EntryList } from "./entries.tsx";
import { AllNutrients, Attention } from "./nutrients.tsx";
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
  const retry = (
    <Button secondary className="" onClick={reload}>
      Yeniden dene
    </Button>
  );

  if (!day) {
    return (
      <Shell>
        {error ? (
          <div role="alert" className="flex flex-col gap-6">
            <header className="-mx-4 border-b-[1.5px] border-line px-5 pb-4">
              <h1 className={titleClass}>Gün açılamadı</h1>
            </header>
            <div className={`${cardClass} flex flex-col items-start gap-4 px-[18px] py-5`}>
              <p>
                {wanted !== null && `Adresteki gün: ${wanted}. `}
                <ErrorMessage error={error} reading />
              </p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                {retry}
                {wanted !== null && (
                  <Link href="/" className={linkClass}>
                    Bugüne dön
                  </Link>
                )}
              </div>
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
      action={{ label: "Ekle", onClick: () => setAdding(true) }}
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
          <div role="alert" className={`${cardClass} flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-[18px] py-4`}>
            <p className="min-w-0 flex-1 basis-56">
              Tazelenemedi, görünen veri eski olabilir. <ErrorMessage error={error} nutrients={meta.nutrients} reading />
            </p>
            {retry}
          </div>
        )}
        {summary.entry_count === 0 ? (
          <EmptyScene onAdd={() => setAdding(true)} />
        ) : (
          <>
            <Scene summary={summary} />
            <Attention summary={summary} />
            {lead && (
              <EntryList
                entries={entries}
                meals={summary.meals}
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

/**
 * Sayfa başlığı: gösteri yazısıyla günün adı, altında etiket rolüyle tarih; sağda önceki ve sonraki gün. Bugünden
 * başka bir günde ad "Dün", "Yarın" ya da haftanın günüdür; tarihin tamamı etiketteki satırdadır, "Bugüne dön"
 * de onun altında. Uzun gün adları ("Cumartesi") 360 px'te kare düğmelerin yanına sığsın diye bir boy küçük yazılır.
 */
function DayHeader({ day: { date, meta } }: { day: Day }) {
  const isToday = date === meta.today;
  const name = dayName(date, meta.today);
  return (
    <header>
      <div className="-mx-4 flex items-end justify-between gap-3 border-b-[1.5px] border-line px-5 pb-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <h1 className={`type-display text-balance ${name.length > 5 ? "text-sheet" : "text-page"}`}>{name}</h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className={labelClass}>{formatDay(date, meta.today)}</span>
            {!isToday && (
              <Link href="/" className="-my-4 inline-flex min-h-12 items-center type-label text-ember-text underline decoration-2 underline-offset-4">
                Bugüne dön
              </Link>
            )}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <DayLink date={addDays(date, -1)} today={meta.today} label="Önceki gün">
            <PreviousIcon />
          </DayLink>
          <DayLink date={addDays(date, 1)} today={meta.today} label="Sonraki gün">
            <NextIcon />
          </DayLink>
        </div>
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
    <Link href={date === today ? "/" : `/?gun=${date}`} aria-label={label} className={squareClass}>
      {children}
    </Link>
  );
}

/** Yükleniyor: sayfanın iskeleti, aynı yerlerde aynı biçimler. Kendiliğinden oynayan hareket yoktur. */
function Loading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <p className="sr-only" role="status">
        Yükleniyor
      </p>
      <div aria-hidden className="-mx-4 flex flex-col gap-3 border-b-[1.5px] border-line px-5 pb-4">
        <div className="h-[2.625rem] w-44 rounded-control bg-track" />
        <div className="h-3 w-48 rounded-full bg-track" />
      </div>
      <div aria-hidden className="min-h-[23rem] rounded-card bg-track" />
      <div aria-hidden className="h-44 rounded-card bg-track" />
    </div>
  );
}
