import { type ReactNode, useEffect, useState } from "react";
import { signIn, signUp, START_PAGE } from "../api.ts";
import { claudeRequest, isFromClaude } from "../claude-request.ts";
import { EmailField, formClass, PasswordField, SubmitButton, useCredentials } from "../credentials.tsx";
import { Link } from "../router.tsx";
import { linkClass } from "../ui.tsx";
import { centeredClass, welcomeClass, WelcomeScene, WelcomeText, welcomeTitleClass } from "../welcome.tsx";
import { Contact, PrivacyLink } from "./privacy.tsx";

/*
 * Giriş ve hesap açma. Claude'dan gelenin adresinde isteğin imzalı sorgusu vardır: iki sayfa arasında taşınır, sunucuya
 * gider ve yanıt izin ekranının adresini söyler. Hesap açmanın kuralları ve iletileri server/http/password-endpoints.ts'te.
 */

/** Sunucunun adresle geri gönderdiği hatalar (http/limits.ts). Ötekiler genel cümleyle söylenir. */
const TOO_MANY = "Kısa sürede çok fazla deneme oldu. Bir dakika sonra yeniden dene; Claude’u bağlıyorsan oradan yeniden başla.";
const FAILED = "Giriş tamamlanamadı. Yeniden dene.";

/** Sayfaya neyle gelindiği; kalanı adresin kendisidir. */
function readAddress() {
  const search = new URLSearchParams(location.search);
  const code = search.get("error");
  const problem = code === null ? undefined : code === "too_many_requests" ? TOO_MANY : FAILED;
  const deleted = search.has("silindi");
  for (const name of ["error", "error_description", "silindi"]) search.delete(name);
  return { problem, deleted, address: `${location.pathname}${search.size > 0 ? `?${search}` : ""}` };
}

/** Claude'u bağlayan, çıkan ve oturumu biten kişi buraya gelir. */
export function SignIn() {
  const [{ problem, deleted, address }] = useState(readAddress);
  // Yenilenen sayfada eski hata durmasın.
  useEffect(() => history.replaceState(history.state, "", address), [address]);
  const { submit, busy, problemAt, general } = useCredentials<"email" | "password">(async (values) => {
    const { url } = await signIn(values, claudeRequest());
    location.replace(url ?? "/");
  }, problem);
  return (
    <AccountPage
      title="Giriş yap"
      lead={isFromClaude() && "Claude hesabına bağlanmak istiyor. Önce giriş yap, sonra neye izin vereceğini görürsün."}
      other={<>Hesabın yok mu? <Switch to="/kayit">Hesap aç</Switch></>}
      forgotten
    >
      {deleted && (
        <p role="status" className="mt-3 text-[1.0625rem] font-semibold">
          Hesabın silindi.
        </p>
      )}
      <form onSubmit={submit} noValidate method="post" className={`${formClass} mt-[22px]`}>
        {general}
        <EmailField problem={problemAt("email")} />
        <PasswordField problem={problemAt("password")} />
        <SubmitButton busy={busy}>Giriş yap</SubmitButton>
      </form>
    </AccountPage>
  );
}

export function SignUp() {
  const { submit, busy, problemAt, general } = useCredentials<"email" | "password">(async (values) => {
    const { url } = await signUp(values, claudeRequest());
    location.replace(url ?? START_PAGE);
  });
  const taken = problemAt("email", (code) => code === "email_taken" && <> <Link href={`/giris${location.search}`} className="underline underline-offset-4">Giriş yap</Link></>);
  return (
    <AccountPage
      title="Hesap aç"
      lead={isFromClaude() && "Hesabını açınca Claude’a neye izin vereceğini görürsün."}
      other={<>Hesabın var mı? <Switch to="/giris">Giriş yap</Switch></>}
    >
      <form onSubmit={submit} noValidate method="post" className={`${formClass} mt-[22px]`}>
        {general}
        <EmailField help="Parolanı unutursan hesabını bu adresle geri alırsın." problem={taken} />
        <PasswordField isNew help="En az 8 karakter." problem={problemAt("password")} />
        <SubmitButton busy={busy}>Hesap aç</SubmitButton>
      </form>
    </AccountPage>
  );
}

type AccountPageProps = { title: string; lead: ReactNode; /** Formun altındaki satır. */ other: ReactNode; /** Altında "Parolamı unuttum" da olsun. */ forgotten?: boolean; children: ReactNode };

/** Sahne üstte (genişte solda), altında tek form. */
export function AccountPage({ title, lead, other, forgotten = false, children }: AccountPageProps) {
  return (
    <main className={`${welcomeClass} ${centeredClass}`}>
      <WelcomeScene short />
      <WelcomeText>
        <h1 className={welcomeTitleClass}>{title}</h1>
        {lead && <p className="mt-3 text-[1.0625rem]">{lead}</p>}
        {children}
        <div className="mt-3.5 text-center">
          <p>{other}</p>
          {forgotten && <Forgotten />}
          {/* Kişisel veri burada istenir: ne olduğu ve neden saklandığı yazılmadan önce okunabilmeli. */}
          <p>
            <PrivacyLink className={otherLinkClass}>Gizlilik</PrivacyLink>
          </p>
        </div>
      </WelcomeText>
    </main>
  );
}

/** E-posta servisi yoktur: bağlantıyı siteyi işleten yollar (README, "Parolasını unutan kişi"). */
export const HowToReset = () => (
  <p className="mt-3 text-[1.0625rem]">
    Hesabının e-postasından <Contact /> adresine “Parolamı unuttum” diye yaz. Yeni parola belirleyeceğin bir bağlantı yollarız.
  </p>
);

function Forgotten() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="parola-unutuldu" onClick={() => setOpen(!open)} className={otherLinkClass}>
        Parolamı unuttum
      </button>
      <div id="parola-unutuldu" hidden={!open} className="pb-2 text-left">
        <HowToReset />
      </div>
    </>
  );
}

export const otherLinkClass = `${linkClass} inline-flex min-h-12 items-center`;
/** Öteki sayfa; Claude'un isteği adreste taşınır. */
const Switch = ({ to, children }: { to: "/giris" | "/kayit"; children: ReactNode }) => (
  <Link href={`${to}${location.search}`} className={otherLinkClass}>
    {children}
  </Link>
);
