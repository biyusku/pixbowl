import { useEffect, useState } from "react";
import { START_PAGE } from "../api.ts";
import { GoogleButton, isFromClaude, returnedProblem, useGoogle } from "../google-sign-in.tsx";
import { ErrorText, linkClass } from "../ui.tsx";
import { centeredClass, welcomeClass, WelcomeScene, WelcomeText, welcomeTitleClass } from "../welcome.tsx";
import { PrivacyLink } from "./privacy.tsx";

/** Sayfaya neyle gelindiği; kalanı adresin kendisidir (Claude'un imzalı isteği orada durur). */
function readAddress(path: string) {
  const search = new URLSearchParams(location.search);
  const problem = returnedProblem(search);
  const deleted = search.has("silindi");
  for (const name of ["error", "error_description", "silindi"]) search.delete(name);
  return { problem, deleted, address: `${path}${search.size > 0 ? `?${search}` : ""}` };
}

/** Google'a gidiş ve dönüşü. `path`: hatayla dönen kişinin geri geleceği sayfa. */
export function useSignIn(path: "/" | "/giris") {
  const [{ problem, deleted, address }] = useState(() => readAddress(path));
  const { goToGoogle, busy, error } = useGoogle(problem);
  // Yenilenen sayfada eski hata durmasın.
  useEffect(() => history.replaceState(null, "", address), [address]);
  return { deleted, busy, error, go: () => void goToGoogle({ callbackURL: START_PAGE, errorCallbackURL: address }) };
}

/**
 * Sitenin kısa kapısı: Claude'u bağlayan, çıkan ve oturumu biten kişi buraya gelir. Claude'dan gelenin adresinde isteğin
 * imzalı sorgusu vardır. Siteyi ilk kez açan aynı ilk ekranı tanıtımın başında görür.
 */
export function SignIn() {
  return (
    <main className={`${welcomeClass} ${centeredClass}`}>
      <Welcome {...useSignIn("/giris")} withPrivacy />
    </main>
  );
}

type Props = ReturnType<typeof useSignIn> & { /** Gizlilik bağlantısı burada; tanıtımda sayfanın sonundadır. */ withPrivacy?: boolean };

/** İlk ekran: sahne, sitenin adı ve Google düğmesi. Bulunduğu kutunun boyunu sahne doldurur. */
export function Welcome({ deleted, busy, error, go, withPrivacy }: Props) {
  return (
    <>
      <WelcomeScene crowded={error !== undefined} />
      <WelcomeText>
        <h1 className={welcomeTitleClass}>Beslenme Takibi</h1>
        {deleted ? (
          <p role="status" className="mt-3 text-[17px] font-semibold">
            Hesabın silindi.
          </p>
        ) : (
          <p className="mt-3 text-[17px]">
            {isFromClaude()
              ? "Claude hesabına bağlanmak istiyor. Önce giriş yap, sonra neye izin vereceğini görürsün."
              : "Ne yediğini Claude’a yaz. Kalorini, proteinini ve öteki besinleri burada gör."}
          </p>
        )}
        {error && (
          <div className="mt-4">
            <ErrorText>{error}</ErrorText>
          </div>
        )}
        <div className="mt-[26px]">
          <GoogleButton onClick={go} disabled={busy} />
        </div>
        <p className="mt-3 text-center text-[14.5px] text-muted">Hesabın yoksa ilk girişte açılır. Ücretsizdir.</p>
        {withPrivacy && (
          <p className="mt-1 text-center">
            <PrivacyLink className={`${linkClass} inline-flex min-h-12 items-center`}>Gizlilik</PrivacyLink>
          </p>
        )}
      </WelcomeText>
    </>
  );
}
