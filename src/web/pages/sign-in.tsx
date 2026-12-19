import { useEffect, useState } from "react";
import { authClient } from "../auth-client.ts";
import { Button, ErrorText, linkClass, Page } from "../ui.tsx";

export function SignIn() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [setupOpen, setSetupOpen] = useState(false);
  // Sayfa bir OAuth isteğinin ortasında açıldıysa adreste imzalı sorgu vardır.
  const inOAuthFlow = new URLSearchParams(location.search).has("sig");

  useEffect(() => {
    fetch("/api/setup")
      .then((response) => response.json())
      .then((body: { open: boolean }) => setSetupOpen(body.open))
      .catch(() => {});
  }, []);

  async function signIn() {
    setBusy(true);
    setError(undefined);
    const result = await authClient.signIn.passkey();
    if (result.error) {
      setBusy(false);
      setError("Giriş yapılamadı. İşlem iptal edilmiş ya da bu cihazda kayıtlı bir passkey bulunmuyor olabilir.");
      return;
    }
    // OAuth akışında istemci eklentisi tarayıcıyı bir sonraki adıma kendisi götürür.
    if (!inOAuthFlow) location.assign("/");
  }

  return (
    <Page title="Giriş yap">
      {inOAuthFlow && <p>Bir uygulama erişim istiyor. Giriş yaptıktan sonra ne istediğini görüp karar vereceksin.</p>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button onClick={signIn} disabled={busy}>
        {busy ? "Bekleniyor…" : "Passkey ile giriş yap"}
      </Button>
      {setupOpen && (
        <a className={linkClass} href="/kurulum">
          Yeni passkey ekle
        </a>
      )}
    </Page>
  );
}
