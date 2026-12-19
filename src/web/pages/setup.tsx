import { type SubmitEvent, useEffect, useState } from "react";
import { createSetupClient } from "../auth-client.ts";
import { Button, ErrorText, linkClass, Page } from "../ui.tsx";

export function Setup() {
  const [open, setOpen] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch("/api/setup")
      .then((response) => response.json())
      .then((body: { open: boolean }) => setOpen(body.open))
      .catch(() => setError("Sunucuya ulaşılamadı."));
  }, []);

  async function register(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const token = String(new FormData(event.currentTarget).get("token")).trim();
    const result = await createSetupClient(token).passkey.addPasskey({ name: "Beslenme Takibi", createSession: true });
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
        <p>
          Passkey eklemek için sunucuda <code>SETUP_TOKEN</code> değişkeni tanımlı olmalı. İşin bitince değişkeni sil;
          kayıt yeniden kapanır.
        </p>
        <a className={linkClass} href="/giris">
          Giriş sayfası
        </a>
      </Page>
    );
  }

  return (
    <Page title="Passkey ekle">
      <p>Bu cihazda parmak izi, yüz ya da ekran kilidiyle giriş yapabilmen için bir passkey oluşturulur.</p>
      <form onSubmit={register} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2 font-medium">
          Kurulum anahtarı
          <input
            name="token"
            type="password"
            required
            autoComplete="off"
            className="min-h-12 rounded-xl border border-stone-300 bg-white px-4 text-base font-normal outline-offset-2 focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-stone-700 dark:bg-stone-900"
          />
          <span className="text-sm font-normal text-stone-600 dark:text-stone-400">
            Sunucudaki <code>SETUP_TOKEN</code> değişkeninin değeri.
          </span>
        </label>
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={busy || !open}>
          {busy ? "Bekleniyor…" : "Passkey oluştur"}
        </Button>
      </form>
    </Page>
  );
}
