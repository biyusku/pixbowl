import type { ReactNode } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { periodRange } from "../../server/services/period.ts";
import { addDays, isDay, weekText } from "../format.ts";
import { NextIcon, PreviousIcon } from "../icons.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { Link, useAddress } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { headerClass, iconButtonClass, linkClass, titleClass, underlinedClass } from "../ui.tsx";
import { WeekNutrients } from "./nutrients.tsx";
import { WeekScene } from "./scene.tsx";
import { useWeek, waterDays } from "./use-week.ts";

const mondayOf = (day: string) => periodRange("week", day).date_from;

/**
 * Hafta sayfası. Adreste `day` varsa o günün haftası, yoksa bu hafta. Haftalar arasında gezinirken başlık yerinde
 * kalır ve hemen yeni haftayı söyler; içeriği yanıt gelince dolar.
 */
export function WeekPage() {
  const wanted = useAddress().searchParams.get("day");
  const { data: week, last, error, reload } = useWeek(wanted);
  // Bugünün ne olduğunu bir kez sunucu söyledikten sonra başlık yanıtı beklemeden yazılabilir.
  const today = (week ?? last)?.meta.today;
  const monday = week?.summary.date_from ?? (today && (wanted === null || isDay(wanted)) ? mondayOf(wanted ?? today) : undefined);

  if (!week && error) {
    return (
      <Shell>
        <Failed title="Hafta açılamadı" lead={wanted !== null && `Adresteki gün: ${wanted}. `} error={error} onRetry={reload}>
          {wanted !== null && (
            <Link href={PAGE.week} className={linkClass}>
              Bu haftaya dön
            </Link>
          )}
        </Failed>
      </Shell>
    );
  }
  return (
    <Shell>
      {today && monday && <WeekHeader monday={monday} today={today} />}
      {week ? (
        <div className="mt-2.5 flex flex-col gap-7">
          {error && <StaleNotice error={error} nutrients={week.meta.nutrients} onRetry={reload} />}
          <WeekScene week={week} />
          {(week.summary.entry_count > 0 || waterDays(week).length > 0) && <WeekNutrients week={week} />}
        </div>
      ) : (
        <Loading header={!(today && monday)} />
      )}
    </Shell>
  );
}

/** Sayfa adı, altında haftanın tarihleri; sağda önceki ve sonraki hafta. Bu haftadan sonrası olmadığı için ok söner. */
function WeekHeader({ monday, today }: { monday: string; today: string }) {
  const current = mondayOf(today);
  return (
    <header className={headerClass}>
      <div className="min-w-0">
        <h1 className={titleClass}>Hafta</h1>
        <p className="mt-[5px] flex flex-wrap items-center gap-x-3.5 text-sm leading-tight text-muted">
          <span aria-live="polite">{weekText(monday, today)}</span>
          {monday !== current && (
            <Link href={PAGE.week} className={underlinedClass}>
              Bu haftaya dön
            </Link>
          )}
        </p>
      </div>
      <div className="-mr-2 flex shrink-0">
        <WeekLink monday={addDays(monday, -7)} current={current} label="Önceki hafta">
          <PreviousIcon />
        </WeekLink>
        <WeekLink monday={addDays(monday, 7)} current={current} label="Sonraki hafta" disabled={monday >= current}>
          <NextIcon />
        </WeekLink>
      </div>
    </header>
  );
}

type WeekLinkProps = { monday: string; current: string; label: string; disabled?: boolean; children: ReactNode };

function WeekLink({ monday, current, label, disabled = false, children }: WeekLinkProps) {
  // Gidilecek yeri olmayan bağlantı: adresi yoktur, odak almaz, ekran okuyucu sönük olduğunu söyler.
  if (disabled) {
    return (
      <a role="link" aria-disabled="true" aria-label={label} className={`${iconButtonClass} opacity-25`}>
        {children}
      </a>
    );
  }
  return (
    <Link href={monday === current ? PAGE.week : `${PAGE.week}?day=${monday}`} aria-label={label} className={iconButtonClass}>
      {children}
    </Link>
  );
}
