import { useCallback, useEffect, useState } from "react";
import { BACKUP_DAYS } from "../server/legal/notice.ts";
import { type Account, ApiError, deleteAccount } from "./api.ts";
import { Dialog, ErrorMessage } from "./form.tsx";
import { GoogleButton, returnedProblem, useGoogle } from "./google-sign-in.tsx";
import { Button, ErrorText } from "./ui.tsx";
import { useDownload } from "./use-download.ts";

/** Yeniden girişe giderken penceredeki hesap. Adrese yazılmaz: e-posta kişisel veridir. */
const EXPECTED = "silinecek-hesap";
const RETURN = "/hesap?sil";

/**
 * Hesap sayfasına, silmek için istenen yeniden girişten mi dönüldü? Kişi Google'da başka bir hesap seçmiş olabilir:
 * `expected` pencerenin gösterdiği hesaptır, oturumdaki o değilse pencere açılmaz.
 */
export function useReturnToDelete() {
  const [returned, setReturned] = useState(() => {
    const search = new URLSearchParams(location.search);
    const expected = sessionStorage.getItem(EXPECTED);
    return search.has("sil") && expected !== null ? { expected, problem: returnedProblem(search) } : undefined;
  });
  useEffect(() => {
    // Yenilenen sayfa pencereyi yeniden açmaz.
    sessionStorage.removeItem(EXPECTED);
    if (location.search) history.replaceState(null, "", "/hesap");
  }, []);
  const forget = useCallback(() => setReturned(undefined), []);
  return [returned, forget] as const;
}

/** @param account Açıldığı andaki hesap. Pencere açıkken değişmez; oturum değişirse sunucu silmez. */
export function DeleteAccount({ account, problem, onClose }: { account: Account; problem?: string; onClose: () => void }) {
  const [recent, setRecent] = useState(account.recent);
  return (
    <Dialog title="Hesabı sil" onClose={onClose}>
      {recent ? (
        <Confirm email={account.email} onStale={() => setRecent(false)} />
      ) : (
        <SignInAgain email={account.email} problem={problem} />
      )}
      <button type="button" onClick={onClose} className="min-h-12 rounded-control text-base font-bold">
        Vazgeç
      </button>
    </Dialog>
  );
}

function Confirm({ email, onStale }: { email: string; onStale: () => void }) {
  const { download, busy: downloading, error: downloadError } = useDownload();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function remove() {
    setBusy(true);
    setError(undefined);
    try {
      await deleteAccount(email);
      location.replace("/giris?silindi");
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) return location.replace("/giris");
      setBusy(false);
      if (failure.code === "sign_in_again") onStale();
      else setError(failure);
    }
  }

  const failed = error ?? downloadError;
  return (
    <>
      <p className="px-1">
        <strong className="font-bold wrap-anywhere">{email}</strong> hesabındaki kayıtlar, besinler, hedefler ve geçmiş siteden hemen silinir,
        Claude’un erişimi kapanır. Yedeklerden en geç {BACKUP_DAYS} gün içinde silinir. Bu işlem geri alınamaz.
      </p>
      {failed && (
        <ErrorText>
          <ErrorMessage error={failed} reading />
        </ErrorText>
      )}
      <button type="button" onClick={download} disabled={downloading} className="min-h-12 rounded-control font-bold text-ember-text">
        {downloading ? "Hazırlanıyor…" : "Önce verilerimi indir"}
      </button>
      <Button danger onClick={remove} disabled={busy}>
        Hesabı kalıcı olarak sil
      </Button>
    </>
  );
}

/** Oturum bir günden eski. */
function SignInAgain({ email, problem }: { email: string; problem?: string }) {
  const { goToGoogle, busy, error } = useGoogle(problem);

  function signIn() {
    sessionStorage.setItem(EXPECTED, email);
    void goToGoogle({ callbackURL: RETURN, errorCallbackURL: RETURN, loginHint: email });
  }

  return (
    <>
      <p className="px-1">
        <strong className="font-bold wrap-anywhere">{email}</strong> hesabını silmek için önce yeniden giriş yap. Google’da aynı hesabı seç; sonra bu
        pencereye dönersin.
      </p>
      {error && <ErrorText>{error}</ErrorText>}
      <GoogleButton onClick={signIn} disabled={busy} />
    </>
  );
}
