import { useCallback } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { ApiError, readPasswordLink, setNewPassword } from "../api.ts";
import { AccountName, formClass, PasswordField, SubmitButton, useCredentials } from "../credentials.tsx";
import { ErrorMessage } from "../form.tsx";
import { Link, useAddress } from "../router.tsx";
import { ErrorText } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { AccountPage, HowToReset, otherLinkClass } from "./sign-in.tsx";

/**
 * Parolasını unutan kişiye yollanan bağlantının sayfası (server/auth/new-password.ts). Kod adresin `#` bölümündedir:
 * tarayıcı onu sunucuya yollamaz, günlüğe düşmez; sunucuya yalnızca istek gövdesinde gider.
 */
export function NewPassword() {
  // Aynı sekmeye ikinci bir bağlantı yapıştırılınca sayfa yeniden yüklenmez, yalnızca kod değişir ve yeniden okunur.
  const code = useAddress().hash.slice(1);
  const { data: link, error } = useLoaded(useCallback(() => readPasswordLink(code), [code]));
  if (link) return <NewPasswordForm code={code} email={link.email} />;
  if (!error) return null;
  const isDead = error instanceof ApiError && error.code === "link_invalid";
  return (
    <AccountPage title={TITLE} lead={isDead && error.message} other={toSignIn}>
      {isDead ? <HowToReset /> : <div className="mt-[22px]"><ErrorText><ErrorMessage error={error} reading /></ErrorText></div>}
    </AccountPage>
  );
}

const TITLE = "Yeni parola belirle";
const toSignIn = (
  <Link href={PAGE.signIn} className={otherLinkClass}>
    Giriş yap
  </Link>
);

function NewPasswordForm({ code, email }: { code: string; email: string }) {
  const { submit, busy, problemAt, general } = useCredentials<"new_password">(async ({ new_password }) => {
    const { url } = await setNewPassword(code, new_password);
    location.replace(url ?? PAGE.today);
  });
  return (
    <AccountPage
      title={TITLE}
      lead={
        <>
          <strong className="wrap-anywhere">{email}</strong> hesabı için. Kaydedince öteki cihazlardaki oturumların ve AI asistanının bağlantısı kapanır.
        </>
      }
      other={toSignIn}
    >
      <form onSubmit={submit} noValidate method="post" className={`${formClass} mt-[22px]`}>
        {general}
        <AccountName email={email} />
        <PasswordField label="Yeni parola" name="new_password" isNew help="En az 8 karakter." problem={problemAt("new_password")} />
        <SubmitButton busy={busy}>Kaydet ve gir</SubmitButton>
      </form>
    </AccountPage>
  );
}
