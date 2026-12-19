import { useEffect, useState } from "react";
import type { ConsentRequest } from "../../server/auth/consent.ts";
import { authClient } from "../auth-client.ts";
import { Button, ErrorText, linkClass, Page } from "../ui.tsx";

const SCOPE_LABELS: Record<string, string> = {
  "nutrition:read": "Beslenme kayıtlarını okuma",
  "nutrition:write": "Beslenme kaydı ekleme, değiştirme ve silme",
  offline_access: "Sen siteyi açmasan da bağlı kalma",
};

export function Consent() {
  const [request, setRequest] = useState<ConsentRequest>();
  const [problem, setProblem] = useState<"session" | "invalid">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    fetch(`/api/consent${location.search}`)
      .then(async (response) => {
        if (response.ok) setRequest((await response.json()) as ConsentRequest);
        else setProblem(response.status === 401 ? "session" : "invalid");
      })
      .catch(() => setProblem("invalid"));
  }, []);

  async function decide(accept: boolean) {
    setBusy(true);
    setError(undefined);
    // Başarılı olursa istemci eklentisi tarayıcıyı isteği yapan uygulamaya götürür.
    const result = await authClient.oauth2.consent({ accept });
    if (result.error) {
      setBusy(false);
      setError("İstek tamamlanamadı. Süresi dolmuş olabilir; uygulamadan yeniden bağlanmayı dene.");
    }
  }

  if (problem === "session") {
    return (
      <Page title="Önce giriş yap">
        <a className={linkClass} href={`/giris${location.search}`}>
          Girişe git ve devam et
        </a>
      </Page>
    );
  }
  if (problem === "invalid") {
    return (
      <Page title="İstek geçersiz">
        <p>Bu izin isteğinin süresi dolmuş ya da adresi değiştirilmiş. Uygulamadan yeniden bağlanmayı dene.</p>
      </Page>
    );
  }
  if (!request) return null;

  return (
    <Page title="Erişim izni isteniyor">
      <dl className="divide-y divide-stone-200 rounded-2xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
        <div className="p-4">
          <dt className="text-sm text-stone-600 dark:text-stone-400">İsteyen uygulama</dt>
          <dd className="text-lg font-semibold break-all">{request.clientHost ?? "Bilinmiyor"}</dd>
          {request.clientName && (
            <dd className="text-sm text-stone-600 dark:text-stone-400">
              Kendini “{request.clientName}” olarak tanıtıyor
            </dd>
          )}
        </div>
        <div className="p-4">
          <dt className="text-sm text-stone-600 dark:text-stone-400">İzin verirsen erişim şu adrese gönderilir</dt>
          <dd className="text-lg font-semibold break-all">{request.redirectHost}</dd>
        </div>
        <div className="p-4">
          <dt className="text-sm text-stone-600 dark:text-stone-400">İstenen izinler</dt>
          <dd>
            <ul className="mt-2 flex flex-col gap-3">
              {request.scopes.map((scope) => (
                <li key={scope}>
                  <span className="block font-medium">{SCOPE_LABELS[scope] ?? "Tanınmayan izin"}</span>
                  <code className="text-sm text-stone-600 dark:text-stone-400">{scope}</code>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      {request.redirectIsLocal && (
        <ErrorText>
          Erişim, bu cihazda çalışan bir programa gidecek. Bağlantıyı az önce kendin başlatmadıysan reddet.
        </ErrorText>
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex flex-col gap-3">
        <Button onClick={() => decide(true)} disabled={busy}>
          İzin ver
        </Button>
        <Button secondary onClick={() => decide(false)} disabled={busy}>
          Reddet
        </Button>
      </div>
    </Page>
  );
}
