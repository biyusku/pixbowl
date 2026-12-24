import { useEffect, useState } from "react";
import type { ConsentRequest } from "../../server/auth/consent.ts";
import { shownAccount } from "../../server/auth/shown-account.ts";
import { SCOPE_TEXTS } from "../../server/scopes.ts";
import { START_PAGE } from "../api.ts";
import { authClient } from "../auth-client.ts";
import { navigate } from "../router.tsx";
import { Button, cardClass, ErrorText, linkClass, Page, primaryClass } from "../ui.tsx";
import { PRIVACY_TAB } from "./privacy.tsx";

/** Kimliği kendi alan adındaki belgeyle kanıtlanan Claude ve Claude Code. */
const CLAUDE_HOSTS = ["claude.ai", "claude.com"];

export function Consent() {
  const [request, setRequest] = useState<ConsentRequest>();
  const [problem, setProblem] = useState<"session" | "invalid">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function load() {
    try {
      const response = await fetch(`/api/consent${location.search}`);
      if (response.ok) {
        const request = (await response.json()) as ConsentRequest;
        // Önce rıza: yeni kişi Claude'dan gelmiş olabilir. İmzalı istek adreste kalır, sonra buraya dönülür.
        if (request.hasConsent) setRequest(request);
        else navigate(`${START_PAGE}${location.search}`, { replace: true });
      } else setProblem(response.status === 401 ? "session" : "invalid");
    } catch {
      setProblem("invalid");
    }
  }
  useEffect(() => void load(), []);

  async function decide(accept: boolean, { email }: ConsentRequest) {
    setBusy(true);
    setError(undefined);
    // Başarılı olursa istemci eklentisi tarayıcıyı isteği yapan uygulamaya götürür.
    const { error: refused } = await authClient.oauth2.consent({ accept }, { headers: shownAccount(email) });
    if (!refused) return;
    // Başka sekmede hesap değiştirilmiş ya da çıkılmış; sayfa şimdiki hesabı göstersin.
    if (refused.status === 409) await load();
    setBusy(false);
    setError(
      refused.status === 409
        ? "Bu tarayıcıda başka bir hesaba geçilmiş. Aşağıdaki hesaba bakıp yeniden karar ver."
        : "İstek tamamlanamadı. Süresi dolmuş olabilir; uygulamadan yeniden bağlanmayı dene.",
    );
  }

  if (problem === "session") {
    return (
      <Page title="Önce giriş yap">
        <p className="px-1 text-muted">İzin isteğini görmek için bu sitede oturum açık olmalı.</p>
        <a className={primaryClass} href={`/giris${location.search}`}>
          Girişe git ve devam et
        </a>
      </Page>
    );
  }
  if (problem === "invalid") {
    return (
      <Page title="İstek geçersiz">
        <div className={`${cardClass} px-[18px] py-5`}>
          <p>Bu izin isteğinin süresi dolmuş ya da adresi değiştirilmiş. Uygulamadan yeniden bağlanmayı dene.</p>
        </div>
      </Page>
    );
  }
  if (!request) return null;

  // Kişiyi sahte uygulamadan koruyan bilgi, erişimin kime gittiğidir: isteyenle aynı yer değilse ikisi de açıkça yazar.
  const oneHost = request.clientHost !== null && request.clientHost === request.redirectHost;
  const isClaude = request.clientHost !== null && CLAUDE_HOSTS.includes(request.clientHost);
  const row = "flex flex-col gap-1 px-[18px] py-4";
  return (
    <Page title="Erişim izni isteniyor">
      {error && <ErrorText>{error}</ErrorText>}
      <dl className={`${cardClass} divide-y-[1.5px] divide-line`}>
        <div className="px-[18px] pt-4 pb-1.5">
          <dt className="text-sm text-muted">Bağlanacak hesap</dt>
          <dd className="mt-1 text-lg font-bold wrap-anywhere">{request.email}</dd>
          <dd>
            <a className={`${linkClass} inline-flex min-h-12 items-center`} href={`/giris${location.search}`}>
              Başka hesapla gir
            </a>
          </dd>
        </div>
        <div className={row}>
          <dt className="text-sm text-muted">İsteyen uygulama</dt>
          <dd className="text-lg font-bold break-all">{request.clientHost ?? "Bilinmiyor"}</dd>
          {!oneHost && request.clientName && <dd className="text-sm text-muted">Kendini “{request.clientName}” olarak tanıtıyor</dd>}
        </div>
        {!oneHost && (
          <div className={row}>
            <dt className="text-sm text-muted">İzin verirsen erişim şu adrese gönderilir</dt>
            <dd className="text-lg font-bold break-all">{request.redirectHost}</dd>
          </div>
        )}
        <div className={row}>
          <dt className="text-sm text-muted">İstenen izinler</dt>
          <dd>
            <ul className="mt-1 flex flex-col gap-2 font-semibold">
              {request.scopes.map((scope) => (
                <li key={scope}>{(SCOPE_TEXTS as Record<string, string>)[scope] ?? "Tanınmayan izin"}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      <p className="px-1 text-[15px]">
        {isClaude ? "Okudukları Claude’un şirketi Anthropic’e gider." : "Okudukları isteyen uygulamaya gider."}{" "}
        <a href={PRIVACY_TAB} target="_blank" rel="noopener" className={`${linkClass} -my-3.5 inline-flex min-h-12 items-center`}>
          Gizlilik<span className="sr-only"> (yeni sekmede)</span>
        </a>
      </p>
      {request.redirectIsLocal && (
        <ErrorText>
          Erişim, bu cihazda çalışan bir programa gidecek. Bağlantıyı az önce kendin başlatmadıysan reddet.
        </ErrorText>
      )}
      <div className="flex flex-col gap-3">
        <Button onClick={() => decide(true, request)} disabled={busy}>
          İzin ver
        </Button>
        <Button secondary onClick={() => decide(false, request)} disabled={busy}>
          Reddet
        </Button>
      </div>
    </Page>
  );
}
