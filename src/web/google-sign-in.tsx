import { useEffect, useState } from "react";
import { authClient } from "./auth-client.ts";
import googleG from "./google-g.png";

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

/** Google'dan hatayla dönüldüyse adresteki kodun cümlesi. */
export function returnedProblem(search: URLSearchParams): string | undefined {
  const code = search.get("error");
  return code === null ? undefined : (PROBLEMS[code] ?? FAILED);
}

type Options = { callbackURL: string; errorCallbackURL: string; /** Google'ın sayfasında önerilecek hesap. */ loginHint?: string };

/** Google'a gidiş. `arrivedWith`: önceki denemeden kalan sorun; yeni deneme başlayınca silinir. */
export function useGoogle(arrivedWith?: string) {
  const [error, setError] = useState(arrivedWith);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Google'ın sayfasından geri tuşuyla dönünce sayfa bıraktığı haliyle, düğmesi basılı durumda gelir.
    const returned = () => setBusy(false);
    addEventListener("pageshow", returned);
    return () => removeEventListener("pageshow", returned);
  }, []);

  async function goToGoogle(options: Options) {
    setBusy(true);
    setError(undefined);
    try {
      // Başarılı olursa istemci tarayıcıyı Google'a götürür; Claude'un isteğini de eklentisi ekler.
      const { error: refused } = await authClient.signIn.social({ provider: "google", ...options });
      if (!refused) return;
      if (refused.status === 429) setError(refused.message);
      else setError(isFromClaude() && refused.status < 500 ? EXPIRED_REQUEST : FAILED);
    } catch {
      setError("Sunucuya ulaşılamadı. Bağlantını denetleyip yeniden dene.");
    }
    setBusy(false);
  }
  return { goToGoogle, busy, error };
}

/** Claude'u bağlayan kişi giriş sayfasına, adresinde isteğin imzalı sorgusuyla gelir. */
export const isFromClaude = () => new URLSearchParams(location.search).has("sig");

export function GoogleButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 w-full items-center justify-center gap-3 rounded-full border border-google-line bg-google px-6 text-[17px] font-semibold text-on-google disabled:opacity-60"
    >
      <img src={googleG} alt="" className="h-[22px]" />
      Google ile devam et
    </button>
  );
}
