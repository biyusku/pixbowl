import { useEffect, useState } from "react";
import { START_PAGE } from "../api.ts";
import { GoogleButton, isFromClaude, returnedProblem, useGoogle } from "../google-sign-in.tsx";
import scene from "../sahne-aksam.png";
import { ErrorText, linkClass } from "../ui.tsx";
import { PrivacyLink } from "./privacy.tsx";

/** Sayfaya neyle gelindiği; kalanı adresin kendisidir (Claude'un imzalı isteği orada durur). */
function readAddress() {
  const search = new URLSearchParams(location.search);
  const problem = returnedProblem(search);
  const deleted = search.has("silindi");
  for (const name of ["error", "error_description", "silindi"]) search.delete(name);
  return { problem, deleted, address: `/giris${search.size > 0 ? `?${search}` : ""}` };
}

/** Siteye girmenin tek kapısı. Claude'u bağlayan kişi de, adresinde isteğin imzalı sorgusuyla, buraya gelir. */
export function SignIn() {
  const [arrived] = useState(readAddress);
  const { goToGoogle, busy, error } = useGoogle(arrived.problem);

  // Yenilenen sayfada eski hata durmasın.
  useEffect(() => history.replaceState(null, "", arrived.address), [arrived]);

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-md flex-col">
      <div
        aria-hidden
        // Hata kutusu sahneye az yer bırakır; o boyda görsel yanları kapatmaya yetmez.
        className={`min-h-[220px] flex-1 bg-night bg-no-repeat [image-rendering:pixelated] ${error ? "bg-cover bg-center" : "bg-size-[auto_128%] bg-position-[74%_0]"}`}
        style={{ backgroundImage: `url(${scene})` }}
      />
      <main className="px-5 pt-[26px] pb-[max(1.875rem,env(safe-area-inset-bottom))]">
        <h1 className="type-display text-welcome">Beslenme Takibi</h1>
        {arrived.deleted ? (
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
          <GoogleButton onClick={() => goToGoogle({ callbackURL: START_PAGE, errorCallbackURL: arrived.address })} disabled={busy} />
        </div>
        <p className="mt-3 text-center text-[14.5px] text-muted">Hesabın yoksa ilk girişte açılır. Ücretsizdir.</p>
        <p className="mt-1 text-center">
          <PrivacyLink className={`${linkClass} inline-flex min-h-12 items-center`}>Gizlilik</PrivacyLink>
        </p>
      </main>
    </div>
  );
}
