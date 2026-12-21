import { type SubmitEvent, useEffect, useState } from "react";
import { createSetupClient } from "../auth-client.ts";
import { Field } from "../form.tsx";
import { Button, cardClass, ErrorText, linkClass, Page } from "../ui.tsx";

export function Setup() {
  const [open, setOpen] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [token, setToken] = useState("");

  useEffect(() => {
    fetch("/api/setup")
      .then((response) => response.json())
      .then((body: { open: boolean }) => setOpen(body.open))
      .catch(() => setError("Sunucuya ulaşılamadı."));
  }, []);

  async function register(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token.trim() === "") {
      setError("Kurulum anahtarını yaz.");
      return;
    }
    setBusy(true);
    setError(undefined);
    const result = await createSetupClient(token.trim()).passkey.addPasskey({ name: "Beslenme Takibi", createSession: true });
    if (!result.error) {
      location.assign("/");
      return;
    }
    setBusy(false);
    setError(
      result.error.status === 403
        ? "Kurulum anahtarı kabul edilmedi."
        : "Passkey kaydedilemedi. İşlem iptal edilmiş ya da cihaz desteklemiyor olabilir.",
    );
  }

  if (open === false) {
    return (
      <Page title="Kurulum kapalı">
        <div className={`${cardClass} px-[18px] py-5`}>
          <p>
            Passkey eklemek için sunucuda <code className="font-mono">SETUP_TOKEN</code> değişkeni tanımlı olmalı. İşin
            bitince değişkeni sil; kayıt yeniden kapanır.
          </p>
        </div>
        <a className={`${linkClass} self-start px-1`} href="/giris">
          Giriş sayfası
        </a>
      </Page>
    );
  }

  return (
    <Page title="Passkey ekle">
      <p className="px-1 text-muted">
        Bu cihazda parmak izi, yüz ya da ekran kilidiyle giriş yapabilmen için bir passkey oluşturulur.
      </p>
      <form onSubmit={register} noValidate className="flex flex-col gap-5">
        <Field
          label="Kurulum anahtarı"
          name="token"
          type="password"
          value={token}
          onChange={setToken}
          hint={
            <>
              Sunucudaki <code className="font-mono">SETUP_TOKEN</code> değişkeninin değeri.
            </>
          }
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={busy || !open}>
          {busy ? "Bekleniyor…" : "Passkey oluştur"}
        </Button>
      </form>
    </Page>
  );
}
