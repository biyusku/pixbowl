import { type ReactNode, useEffect, useState } from "react";
import { readConnections } from "../api.ts";
import { navigate } from "../router.tsx";
import { QuietButton, StepButton, StepPage } from "../start/step.tsx";
import { Button, cardClass, secondaryClass } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { CLAUDE_CONNECTORS, FIRST_MESSAGE, HOW_TO_ADD } from "./claude.ts";

/** Sayfa önde dururken bağlantının kurulup kurulmadığı bu arayla sorulur. */
const ASK_EVERY_MS = 10_000;

/**
 * Claude hesabı kullanmaya başladı mı. Yanıt "evet" olana kadar arada bir sorulur; sekme arkadayken hiç sorulmaz, öne
 * gelince hemen sorulur (`useLoaded`). İzin verilmiş olması yetmez: Claude'un gerçekten bağlanması beklenir.
 */
function useConnected() {
  const { data, error, reload } = useLoaded(readConnections);
  const connected = data?.connections.some(({ last_used }) => last_used !== null);
  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void reload(), ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [connected, reload]);
  return { connected, unknown: data === undefined && error !== undefined };
}

type Props = { /** Bağlanan kişi Bugün'e geçer. */ onFinished: () => void; onSkip: () => void; busy?: boolean };

/** Claude'u bağlamanın üç adımı. İlk açılışın son sayfasıdır, sonra Hesap'tan da açılır. */
export function ConnectStep({ onFinished, onSkip, busy }: Props) {
  const { connected, unknown } = useConnected();
  return (
    <StepPage
      title="Claude’unu bağla"
      lead="Bir kez yapılır. Claude’un ücretsiz hesabı da olur. Bilgisayardan daha kolaydır; sonra telefonundaki Claude’da da çalışır."
      actions={
        connected ? (
          <StepButton type="button" onClick={onFinished} disabled={busy}>
            Bugüne geç
          </StepButton>
        ) : (
          <QuietButton onClick={onSkip} disabled={busy}>
            Sonra bağlarım
          </QuietButton>
        )
      }
    >
      <ol className={`${cardClass} divide-y divide-line px-4`}>
        <Step number={1} name="Bu adresi kopyala">
          <Address />
        </Step>
        <Step number={2} name="Claude’da bağlayıcı ekle">
          <p className="text-[15px] text-muted">{HOW_TO_ADD}</p>
          <a href={CLAUDE_CONNECTORS} target="_blank" rel="noopener" className={`${secondaryClass} max-w-full`}>
            Claude’u aç<span className="sr-only"> (yeni sekmede)</span>
          </a>
        </Step>
        <Step number={3} name="İzin ver">
          <p className="text-[15px] text-muted">Claude seni buraya getirir. Aynı Google hesabıyla gir ve izin ver.</p>
        </Step>
      </ol>
      <div role="status" className="mt-[18px] flex min-h-6 flex-col items-center gap-2 text-center">
        {connected === false && (
          <p className="flex items-center gap-2 font-bold">
            <span className="size-[11px] shrink-0 rounded-full border-[2.5px] border-rest" />
            Bağlantı bekleniyor
          </p>
        )}
        {connected && (
          <>
            <p className="flex items-center gap-2 font-bold text-met">
              <span className="size-[11px] shrink-0 rounded-full bg-met" />
              Claude bağlandı
            </p>
            <p className="text-balance">Şimdi Claude’a yaz: “{FIRST_MESSAGE}”</p>
          </>
        )}
        {unknown && <p className="text-muted">Bağlantının durumu şu an okunamıyor.</p>}
      </div>
    </StepPage>
  );
}

const Step = ({ number, name, children }: { number: number; name: string; children: ReactNode }) => (
  <li className="flex gap-[15px] py-4">
    <span className="grid size-[27px] shrink-0 place-items-center rounded-full bg-ink text-[14.5px] font-extrabold text-paper">{number}</span>
    <div className="flex min-w-0 flex-col items-start gap-[9px]">
      <p className="type-strong text-[17px]">{name}</p>
      {children}
    </div>
  </li>
);

function Address() {
  const address = `${location.origin}/mcp`;
  const [copied, setCopied] = useState<boolean>();
  const copy = () => navigator.clipboard.writeText(address).then(
    () => setCopied(true),
    () => setCopied(false),
  );
  return (
    <>
      <code className="font-mono font-semibold break-all select-all">{address}</code>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button secondary className="" onClick={copy}>
          Kopyala
        </Button>
        <p role="status" className="text-sm font-semibold">
          {copied === true && "Kopyalandı."}
          {copied === false && "Kopyalanamadı; adresi seçip kopyala."}
        </p>
      </div>
    </>
  );
}

/** Aynı sayfa, sonradan Hesap'tan açılınca. */
export const ConnectClaude = () => <ConnectStep onFinished={() => navigate("/")} onSkip={() => navigate("/hesap", { replace: true })} />;
