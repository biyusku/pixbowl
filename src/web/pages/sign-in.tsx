import { useEffect, useState } from "react";
import { authClient } from "../auth-client.ts";
import googleG from "../google-g.png";
import scene from "../sahne-aksam.png";
import { ErrorText } from "../ui.tsx";

const EXPIRED = "Giriş isteğinin süresi dolmuş. Yeniden dene; Claude’u bağlıyorsan oradan yeniden başla.";
/** Hatayla dönen girişin kodu: ne olduğu ve ne yapılacağı. Kodlar auth/google.ts'ten, http/limits.ts'ten ve kütüphaneden gelir. */
const PROBLEMS: Record<string, string> = {
  access_denied: "Google’da vazgeçtin. Girmek için yeniden dene.",
  email_not_verified: "Bu Google hesabının e-postası doğrulanmamış. Google’da doğrula ya da başka bir hesap seç.",
  account_not_linked: "Bu e-posta burada başka bir Google hesabıyla kayıtlı. O hesabı seç.",
  state_mismatch: EXPIRED,
  state_not_found: EXPIRED,
  too_many_requests: "Kısa sürede çok fazla deneme oldu. Bir dakika sonra yeniden dene; Claude’u bağlıyorsan oradan yeniden başla.",
};
const EXPIRED_REQUEST = "Bağlantı isteğinin süresi dolmuş. Claude’dan yeniden bağlan.";
const FAILED = "Giriş tamamlanamadı. Yeniden dene.";

/** Google'dan hatayla dönüldüyse kodu; kalanı adresin kendisidir (Claude'un imzalı isteği orada durur). */
function readAddress() {
  const search = new URLSearchParams(location.search);
  const code = search.get("error");
  search.delete("error");
  search.delete("error_description");
  return { problem: code === null ? undefined : (PROBLEMS[code] ?? FAILED), address: `/giris${search.size > 0 ? `?${search}` : ""}` };
}

/** Siteye girmenin tek kapısı. Claude'u bağlayan kişi de, adresinde isteğin imzalı sorgusuyla, buraya gelir. */
export function SignIn() {
  const [arrived] = useState(readAddress);
  const [error, setError] = useState(arrived.problem);
  const [busy, setBusy] = useState(false);
  const fromClaude = new URLSearchParams(location.search).has("sig");

  useEffect(() => {
    // Yenilenen sayfada eski hata durmasın.
    history.replaceState(null, "", arrived.address);
    // Google'ın sayfasından geri tuşuyla dönünce sayfa bıraktığı haliyle, düğmesi basılı durumda gelir.
    const returned = () => setBusy(false);
    addEventListener("pageshow", returned);
    return () => removeEventListener("pageshow", returned);
  }, [arrived]);

  async function signIn() {
    setBusy(true);
    setError(undefined);
    try {
      // Başarılı olursa istemci tarayıcıyı Google'a götürür; Claude'un isteğini de eklentisi ekler.
      const { error: refused } = await authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: arrived.address });
      if (!refused) return;
      if (refused.status === 429) setError(refused.message);
      else setError(fromClaude && refused.status < 500 ? EXPIRED_REQUEST : FAILED);
    } catch {
      setError("Sunucuya ulaşılamadı. Bağlantını denetleyip yeniden dene.");
    }
    setBusy(false);
  }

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
        <p className="mt-3 text-[17px]">
          {fromClaude
            ? "Claude hesabına bağlanmak istiyor. Önce giriş yap, sonra neye izin vereceğini görürsün."
            : "Ne yediğini Claude’a yaz. Kalorini, proteinini ve öteki besinleri burada gör."}
        </p>
        {error && (
          <div className="mt-4">
            <ErrorText>{error}</ErrorText>
          </div>
        )}
        <button
          type="button"
          onClick={signIn}
          disabled={busy}
          className="mt-[26px] flex min-h-14 w-full items-center justify-center gap-3 rounded-full border border-google-line bg-google px-6 text-[17px] font-semibold text-on-google disabled:opacity-60"
        >
          <img src={googleG} alt="" className="h-[22px]" />
          Google ile devam et
        </button>
        <p className="mt-3 text-center text-[14.5px] text-muted">Hesabın yoksa ilk girişte açılır. Ücretsizdir.</p>
      </main>
    </div>
  );
}
