import { Fragment, type ReactNode } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { CONTACT_MARK, CONTROLLER_MARK, NOTICE, NOTICE_VERSION } from "../../server/legal/notice.ts";
import { shortDay } from "../format.ts";
import { PreviousIcon } from "../icons.tsx";
import { Link, navigate } from "../router.tsx";
import { isSignedOut } from "../signed-out.ts";
import { cardClass, iconButtonClass, linkClass, noteClass, SectionHeading, titleClass } from "../ui.tsx";

/** Sayfaya sitenin içinden gelindiğini geçmiş kaydında söyler: geri düğmesi o sayfaya, adresindeki istek bozulmadan döner. */
const INSIDE = "siteden";
/** İzin ekranından yeni sekmede açılır, oradaki imzalı istek yerinde kalır. Geri düğmesi sekmeyi kapatır. */
export const PRIVACY_TAB = `${PAGE.privacy}?tab`;

export function PrivacyLink({ className = linkClass, children }: { className?: string; children: ReactNode }) {
  return (
    <Link href={PAGE.privacy} state={INSIDE} className={className}>
      {children}
    </Link>
  );
}

/** Aydınlatma metni; oturumsuz da açılır. Metnin kendisi server/legal/notice.ts'te. */
export function Privacy() {
  const back = () => {
    if (history.state === INSIDE) return history.back();
    // Tarayıcı izin vermezse sekme kapanmaz, oturumu olan Bugün'e, olmayan sitenin ana sayfasına geçer.
    if (location.search === "?tab") window.close();
    if (isSignedOut()) location.assign("/");
    else navigate(PAGE.today);
  };
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-8 px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-10">
      <div className="flex flex-col gap-2">
        <header className="flex min-h-13 items-center">
          <button type="button" onClick={back} aria-label="Geri" className={`${iconButtonClass} -mr-2 -ml-2.5`}>
            <PreviousIcon />
          </button>
          <h1 className={titleClass}>Gizlilik</h1>
        </header>
        <p className="px-1">Neyi, neden sakladığımız, kime gittiği ve ne isteyebileceğin.</p>
      </div>
      {NOTICE.map(({ title, intro = [], items, outro = [] }, index) => (
        <section key={title} aria-labelledby={`bolum-${index}`} className="flex flex-col gap-3">
          <SectionHeading id={`bolum-${index}`}>{title}</SectionHeading>
          {intro.length > 0 && <Paragraphs texts={intro} />}
          {items && (
            <dl className={`${cardClass} divide-y-[1.5px] divide-line px-[18px]`}>
              {items.map(({ name, text }) => (
                <div key={name} className="py-3.5">
                  <dt className="font-semibold">{name}</dt>
                  <dd className="mt-0.5 text-[15px] leading-snug text-muted">{text}</dd>
                </div>
              ))}
            </dl>
          )}
          {outro.length > 0 && <Paragraphs texts={outro} />}
        </section>
      ))}
      <p className={noteClass}>Bu metin {shortDay(NOTICE_VERSION.slice(0, 10), "")} tarihlidir. Değişirse girişte yeniden gösterilir.</p>
    </main>
  );
}

const Paragraphs = ({ texts }: { texts: string[] }) => (
  <div className="flex flex-col gap-3 px-1 leading-normal">
    {texts.map((text) => (
      <p key={text}>
        {text.split(/(\{[^}]+\})/).map((part, index) => (
          <Fragment key={index}>{part === CONTROLLER_MARK ? <Controller /> : part === CONTACT_MARK ? <Contact /> : part}</Fragment>
        ))}
      </p>
    ))}
  </div>
);

/** Sunucunun sayfaya yazdığı ad ve adres (http/site.ts). Yerelde tanımlı olmayabilir; yayında sunucu onlarsız açılmaz. */
const written = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;

const Controller = () => <strong className="wrap-anywhere">{written("controller-name") ?? "(yerelde tanımlı değil)"}</strong>;

export function Contact() {
  const address = written("contact-email");
  if (!address) return <strong>(yerelde tanımlı değil)</strong>;
  return (
    <a href={`mailto:${address}`} className={`${linkClass} wrap-anywhere`}>
      {address}
    </a>
  );
}
