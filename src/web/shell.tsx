import { type ReactNode, useEffect } from "react";
import type { PagePath } from "../server/http/pages.ts";
import { authClient } from "./auth-client.ts";
import { AccountIcon, PlusIcon, TodayIcon } from "./icons.tsx";
import { Link, useAddress } from "./router.tsx";

/**
 * Alt gezinme: yalnızca simge. Yeni sayfa buraya ve main.tsx'e eklenir; var olmayan sayfaya bağlantı
 * konmaz. Her simge 64 px'lik bir yuva tutar: beş simge 360 px'te de sığar.
 */
const TABS: { href: PagePath; label: string; icon: (props: { className?: string }) => ReactNode }[] = [
  { href: "/", label: "Bugün", icon: TodayIcon },
  { href: "/hesap", label: "Hesap", icon: AccountIcon },
];

type Props = {
  children: ReactNode;
  /** Sayfanın ana işi: sağ altta, gezinmenin üstünde yüzen turuncu daire. Adı ekran okuyucuya söylenir. */
  action?: { label: string; onClick: () => void };
  /** Son işlemin sonucu; gezinmenin hemen üstünde. */
  notice?: ReactNode;
};

/** Oturum isteyen bütün sayfaların çerçevesi. Masaüstünde de ortalanmış dar bir sütundur. */
export function Shell({ children, action, notice }: Props) {
  const { pathname } = useAddress();

  useEffect(() => {
    // Yanıt gelmediyse (bağlantı yok) oturumun kapandığı söylenemez; yalnızca açık yanıtta yönlendirilir.
    authClient
      .getSession()
      .then(({ data, error }) => {
        if (!data && !error) location.replace("/giris");
      })
      // Ağ hatası yanıt değildir; sayfa ulaşılamadığını kendi söyler.
      .catch(() => {});
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-md grow px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-24">{children}</main>
      <div className="pointer-events-none sticky bottom-0 z-10 flex flex-col">
        {action && (
          <div className="mx-auto flex w-full max-w-md justify-end px-4 pb-3.5">
            <button
              type="button"
              aria-label={action.label}
              onClick={action.onClick}
              className="pointer-events-auto grid size-14 place-items-center rounded-full bg-ember text-on-ember shadow-warm"
            >
              <PlusIcon />
            </button>
          </div>
        )}
        {notice && <div className="pointer-events-auto mx-auto w-full max-w-md">{notice}</div>}
        <nav aria-label="Sayfalar" className="pointer-events-auto border-t-[1.5px] border-line bg-paper">
          <div className="mx-auto flex max-w-md justify-around px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {TABS.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-label={label}
                aria-current={pathname === href ? "page" : undefined}
                className="group relative grid h-14 w-16 place-items-center rounded-control text-rest aria-[current=page]:text-ink"
              >
                <Icon className="size-[30px]" />
                {/* Etkin sayfa yalnızca renkle söylenmez: simgenin altında küçük bir çizgi. */}
                <span aria-hidden className="absolute bottom-1 hidden h-1 w-5 rounded-full bg-ink group-aria-[current=page]:block" />
              </Link>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
