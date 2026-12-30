import { type ReactNode, useEffect, useRef } from "react";
import { PAGE, type PagePath } from "../server/http/pages.ts";
import { ApiError, readStart, START_PAGE } from "./api.ts";
import { AccountIcon, PlusIcon, TargetsIcon, TodayIcon, WeekIcon } from "./icons.tsx";
import { Link, navigate, takeState, useAddress } from "./router.tsx";

type Tab = { href: PagePath; /** Bu sayfadan girilen, gezinmede yeri olmayan sayfa; orada da bu simge etkindir. */ child?: PagePath; label: string; icon: (props: { className?: string }) => ReactNode };

/** Alt gezinme: yalnızca simge, ortada Ekle. Yeni sayfa buraya ve main.tsx'e eklenir; var olmayan sayfaya bağlantı konmaz. */
const BEFORE_ADD: Tab[] = [
  { href: PAGE.today, label: "Bugün", icon: TodayIcon },
  { href: PAGE.week, label: "Hafta", icon: WeekIcon },
];
const AFTER_ADD: Tab[] = [
  { href: PAGE.targets, label: "Hedefler", icon: TargetsIcon },
  { href: PAGE.account, child: PAGE.history, label: "Hesap", icon: AccountIcon },
];

/** Başka sayfadan Ekle'ye basılınca Bugün'e taşınan istek. Adreste değil geçmiş kaydındadır ve okununca silinir. */
const ADD = "ekle";

type Props = {
  children: ReactNode;
  /** Ekle'ye basılınca ne olacağı. Verilmezse Bugün sayfası bugünün ekleme penceresiyle açılır. */
  onAdd?: () => void;
  /** Rızası olmayana ve ilk açılışı bitmeyene de açık sayfa: verisini indirebilsin, hesabını silebilsin. */
  beforeConsent?: boolean;
  /** Son işlemin sonucu; gezinmenin hemen üstünde. */
  notice?: ReactNode;
};

/** Oturum isteyen bütün sayfaların çerçevesi. Masaüstünde de ortalanmış dar bir sütundur. */
export function Shell({ children, onAdd = openAddToday, beforeConsent = false, notice }: Props) {
  const add = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    readStart().then(
      ({ consent, step }) => {
        // İlk açılışı yarıda kalan da kaldığı yere döner.
        if ((consent !== "given" || step !== "done") && !beforeConsent) navigate(START_PAGE, { replace: true });
      },
      (failure: unknown) => {
        // Yanıt gelmediyse (bağlantı yok) oturumun kapandığı söylenemez; sayfa ulaşılamadığını kendi söyler.
        if (failure instanceof ApiError && failure.status === 401) location.replace(PAGE.signIn);
      },
    );
  }, [beforeConsent]);

  // Başka sayfadan gelen istek düğmeye burada basılmış gibi işler: pencere kapanınca odak yine Ekle'ye döner.
  useEffect(() => {
    if (!takeState(ADD)) return;
    add.current?.focus();
    add.current?.click();
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-md grow px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-8">{children}</main>
      <div className="pointer-events-none sticky bottom-0 z-10 flex flex-col">
        {notice && <div className="pointer-events-auto mx-auto w-full max-w-md">{notice}</div>}
        <nav aria-label="Sayfalar" className="pointer-events-auto border-t-[1.5px] border-line bg-paper">
          <div className="mx-auto grid max-w-md grid-cols-5 items-center px-3 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            {BEFORE_ADD.map((tab) => (
              <TabLink key={tab.href} {...tab} />
            ))}
            <button
              ref={add}
              type="button"
              aria-label="Ekle"
              onClick={onAdd}
              className="grid size-13 place-items-center justify-self-center rounded-full bg-ember text-on-ember"
            >
              <PlusIcon />
            </button>
            {AFTER_ADD.map((tab) => (
              <TabLink key={tab.href} {...tab} />
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

function openAddToday() {
  navigate(PAGE.today, { state: ADD });
}

function TabLink({ href, child, label, icon: Icon }: Tab) {
  const { pathname } = useAddress();
  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={pathname === href ? "page" : pathname === child ? "true" : undefined}
      className="grid h-13 place-items-center rounded-control text-rest aria-[current]:text-ink"
    >
      <Icon className="size-[27px]" />
    </Link>
  );
}
