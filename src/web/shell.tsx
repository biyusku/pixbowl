import { type ReactNode, useEffect } from "react";
import type { PagePath } from "../server/http/pages.ts";
import { authClient } from "./auth-client.ts";
import { Link, useAddress } from "./router.tsx";

/** Alt gezinme. Yeni sayfa buraya ve main.tsx'e eklenir; var olmayan sayfaya bağlantı konmaz. */
const TABS: { href: PagePath; label: string }[] = [
  { href: "/", label: "Bugün" },
  { href: "/hesap", label: "Hesap" },
];

type Props = {
  children: ReactNode;
  /** Sayfanın en sık yapılan işi; alt çubukta, sağ başparmağın altında durur. */
  action?: ReactNode;
  /** Son işlemin sonucu; alt çubuğun hemen üstünde. */
  notice?: ReactNode;
};

/** Oturum isteyen bütün sayfaların çerçevesi. */
export function Shell({ children, action, notice }: Props) {
  const { pathname } = useAddress();

  useEffect(() => {
    // Yanıt gelmediyse (bağlantı yok) oturumun kapandığı söylenemez; yalnızca açık yanıtta yönlendirilir.
    authClient.getSession().then(({ data, error }) => {
      if (!data && !error) location.replace("/giris");
    });
  }, []);

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <main className="grow px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8">{children}</main>
      <div className="sticky bottom-0 z-10">
        {notice}
        <nav
          aria-label="Sayfalar"
          className="flex items-center gap-1 border-t border-line bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:rounded-t-2xl sm:border-x"
        >
          {TABS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className="flex min-h-12 items-center rounded-xl px-4 font-semibold text-muted outline-offset-2 focus-visible:outline-2 focus-visible:outline-link aria-[current=page]:bg-track aria-[current=page]:text-ink"
            >
              {label}
            </Link>
          ))}
          <div className="ml-auto">{action}</div>
        </nav>
      </div>
    </div>
  );
}
