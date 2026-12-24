import type { ReactNode } from "react";
import { useSignIn, Welcome } from "../pages/sign-in.tsx";
import { PrivacyLink } from "../pages/privacy.tsx";
import { Scene } from "../today/scene.tsx";
import { Today } from "../today/today.tsx";
import { columnClass, saidClass, welcomeClass } from "../welcome.tsx";
import { COVERAGE, MESSAGE, REPLY, SAMPLE_DAY } from "./sample.ts";

/** Sayfa oturum çerezi olmadan mı açıldı; sunucu yazar (server/http/site.ts). */
const isSignedOut = () => document.querySelector('meta[name="signed-out"]') !== null;

/** Ana adres: oturumu olana Bugün, olmayana tanıtım. */
export const Home = () => (isSignedOut() ? <Intro /> : <Today />);

/** İlk ekranı giriş sayfasının kendisidir; altında ne olduğu üç kısa bölümle anlatılır. */
function Intro() {
  const signIn = useSignIn("/");
  const fromBottom = () => {
    // Düğmenin durumu ve olası hata en üsttedir.
    scrollTo(0, 0);
    signIn.go();
  };
  return (
    <main className={welcomeClass}>
      <div className="flex min-h-[min(100svh,844px)] flex-col lg:-mb-[30px] lg:min-h-0 lg:pt-[62px]">
        <Welcome {...signIn} />
      </div>
      <Section title="Yazman yeter">
        <ul aria-label="Örnek yazışma" className="grid gap-2.5">
          <li className={saidClass}>
            <span className="sr-only">Sen: </span>
            {MESSAGE}
          </li>
          <li className="max-w-[88%] justify-self-start rounded-card rounded-bl-[5px] border-[1.5px] border-line bg-card px-4 py-3">
            <span className="sr-only">Claude: </span>
            {REPLY}
          </li>
        </ul>
        <Note>
          Claude, Anthropic’in yapay zekâ asistanıdır; ücretsiz hesabı yeter. Ne yediğini hesaplar ve buraya yazar. Yanlışsa ona söyleyerek ya da
          buradan düzeltirsin.
        </Note>
      </Section>
      <Section title="Günün burada">
        <Scene summary={SAMPLE_DAY} label="Örnek gün" />
        <Note>{COVERAGE}</Note>
      </Section>
      <Section title="Verin senin">
        <Note>Öteki kullanıcılar kayıtlarını göremez. Reklam yok, verin satılmaz. Hepsini indirebilir, hesabınla birlikte silebilirsin.</Note>
      </Section>
      <footer className={`${columnClass} mt-[38px] flex flex-wrap justify-between gap-x-4 border-t-[1.5px] border-line pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] font-semibold`}>
        <PrivacyLink className="inline-flex min-h-12 items-center">Gizlilik</PrivacyLink>
        <button type="button" onClick={fromBottom} disabled={signIn.busy} className="min-h-12 font-semibold">
          Google ile devam et
        </button>
      </footer>
    </main>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className={`${columnClass} mt-[34px] lg:mt-[52px]`}>
    <h2 className="mb-3.5 type-display text-[25px] leading-none">{title}</h2>
    <div className="flex flex-col gap-[13px]">{children}</div>
  </section>
);

const Note = ({ children }: { children: ReactNode }) => <p className="text-muted">{children}</p>;
