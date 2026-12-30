import { type ReactNode, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { isWater } from "../../server/services/water-nutrient.ts";
import { type ApiError, type Entry, type NewDrink, type NutrientTarget, removeWater, restoreEntry, restoreFood, restoreWater, type WaterResult } from "../api.ts";
import { addDays, formatAmount, formatDay } from "../format.ts";
import { leadOf } from "../labels.ts";
import { dayPage, Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Notice, type NoticeContent } from "../notice.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { hasTarget } from "../start/target-setup.tsx";
import { CalculateLink } from "../targets/calculate-link.tsx";
import { TargetDialog } from "../targets/target-dialog.tsx";
import { cardClass, headerClass, iconButtonClass, linkClass, titleClass, underlinedClass } from "../ui.tsx";
import { AddDialog } from "./add.tsx";
import { timeFor } from "./defaults.ts";
import { EditDialog } from "./edit.tsx";
import { EntryList } from "./entries.tsx";
import { Nutrients } from "./nutrients.tsx";
import { EmptyScene, Scene } from "./scene.tsx";
import { type Day, useDay, type Written } from "./use-day.ts";
import { useQuickWater } from "./use-quick-water.ts";
import { WaterCard } from "./water.tsx";
import { WaterDialog } from "./water-dialog.tsx";

/** Adreste `day` varsa o gün, yoksa bugün. Gün değişince sayfanın durumu baştan kurulur. */
export function Today() {
  const wanted = useAddress().searchParams.get("day");
  return <DayPage key={wanted} wanted={wanted} />;
}

function DayPage({ wanted }: { wanted: string | null }) {
  const { day, error, reload, apply, applyWater } = useDay(wanted);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Entry>();
  const [drinking, setDrinking] = useState(false);
  const [target, setTarget] = useState<NutrientTarget>();
  const [notice, setNotice] = useState<NoticeContent & { id: string }>();

  /** Her bildirim kendi bileşenidir: "geri al"ın istek kimliği bir öncekinden kalmasın. */
  const say = (content: NoticeContent) => setNotice({ id: crypto.randomUUID(), ...content });

  /** Sonucu sayfaya işler ve ne olduğunu söyler. Kayıt başka güne yazıldıysa listede görünmez, nerede olduğu yazılır. */
  function show(written: Written, text: string, { warnings, undo }: Pick<NoticeContent, "warnings" | "undo"> = {}) {
    apply(written);
    tell(written.entries.find((entry) => entry.deleted_at === null && entry.day !== day?.date)?.day, { text, warnings, undo });
  }

  function tell(movedTo: string | undefined, content: NoticeContent) {
    say({ ...content, movedTo });
    // Bugün sayfası açıkken gün değişmiş olabilir.
    if (movedTo !== undefined && wanted === null) void reload();
  }

  /** `show` gibi, su için. */
  function showWater(written: WaterResult, text: string, undo?: NoticeContent["undo"]) {
    applyWater(written);
    tell(written.added.find((drink) => drink.day !== day?.date)?.day, { text, warnings: written.warnings, undo });
  }
  const showAdded = (written: WaterResult) => {
    const amount = amountOf(written.added);
    showWater(written, `Su eklendi: ${amount}`, async (key) => {
      for (const { id } of written.added) showWater(await removeWater(id, key), `Geri alındı: ${amount} su`);
    });
  };
  const quick = useQuickWater(showAdded);

  // Adresteki gün geçersizse eklenecek gün yoktur; Ekle bugünün penceresini açar. Bağlantı hatasında gün bellidir.
  const isInvalidDay = !day && error?.status === 400;

  // Yazılamamış su öteki bildirimlerin önündedir: arada kalıp sonraki dokunuşla habersizce gitmesin.
  const unsent = quick.failure && {
    text: quick.failure.drinks.length === 1 ? `Su eklenemedi: ${amountOf(quick.failure.drinks)}` : `${quick.failure.drinks.length} su kaydı eklenemedi`,
    failure: quick.failure.error,
    retry: quick.failure.again ? quick.retry : undefined,
    onClose: () => {
      quick.drop();
      // Yanıtı yolda kaybolan istek yazılmış olabilir; ne olduğunu sunucu söyler.
      void reload();
    },
  };

  return (
    <Shell
      onAdd={isInvalidDay ? undefined : () => setAdding(true)}
      notice={
        day && (unsent ? <Notice {...unsent} {...namesOf(day)} /> : notice && <Notice key={notice.id} {...notice} {...namesOf(day)} onClose={() => setNotice(undefined)} />)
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
      {drinking && day?.summary.water && (
        <WaterDialog
          date={day.date}
          meta={day.meta}
          water={day.summary.water}
          nutrient={waterOf(day)}
          onAdded={(written) => {
            setDrinking(false);
            showAdded(written);
          }}
          onRemoved={(written) => {
            setDrinking(false);
            const amount = amountOf(written.removed);
            showWater(written, `Su silindi: ${amount}`, async (key) => {
              for (const { id } of written.removed) showWater(await restoreWater(id, key), `Geri alındı: ${amount} su`);
            });
          }}
          onTarget={(item) => {
            setDrinking(false);
            setTarget(item);
          }}
          onClose={() => setDrinking(false)}
        />
      )}
      {target && day && (
        <TargetDialog
          item={target}
          today={day.meta.today}
          onSaved={(_current, text) => {
            setTarget(undefined);
            say({ text });
            void reload();
          }}
          onClose={() => setTarget(undefined)}
        />
      )}
      {day ? (
        <DayContent day={day} error={error} onRetry={reload} onAdd={() => setAdding(true)} onOpen={setEditing}>
          {day.summary.water && (
            <WaterCard
              water={day.summary.water}
              nutrient={waterOf(day)}
              waiting={quick.waiting}
              onAdd={(amount_ml) => quick.add({ amount_ml, drunk_at: timeFor(day.date, day.meta) })}
              onOpen={() => setDrinking(true)}
            />
          )}
        </DayContent>
      ) : error ? (
        <Failed title="Gün açılamadı" lead={wanted !== null && `Adresteki gün: ${wanted}. `} error={error} onRetry={reload}>
          {wanted !== null && (
            <Link href={PAGE.today} className={linkClass}>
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

const namesOf = ({ meta }: Day) => ({ today: meta.today, nutrients: meta.nutrients });
/** Su satırı besin listesinden hiç çıkmaz; toplamını ve hedefini kart gösterir. */
const waterOf = ({ summary }: Day) => summary.nutrients.find(isWater)!;
const amountOf = (drinks: Pick<NewDrink, "amount_ml">[]) => drinks.map(({ amount_ml }) => formatAmount(amount_ml, "ml")).join(", ");

type DayContentProps = { /** Sahne kartının altındaki su kartı; kaydı olmayan günde de durur. */ children: ReactNode; day: Day; error: ApiError | undefined; onRetry: () => void; onAdd: () => void; onOpen: (entry: Entry) => void };

function DayContent({ day, error, onRetry, onAdd, onOpen, children }: DayContentProps) {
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
          <>
            <EmptyScene onAdd={onAdd} drank={(summary.water?.drinks.length ?? 0) > 0} />
            {children}
          </>
        ) : (
          <>
            <Scene summary={summary} />
            {children}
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
            <Link href={PAGE.today} className={underlinedClass}>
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
    <Link href={dayPage(date, today)} aria-label={label} className={iconButtonClass}>
      {children}
    </Link>
  );
}
