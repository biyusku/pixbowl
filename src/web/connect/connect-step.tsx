import { type ReactNode, useEffect, useState } from "react";
import { type ConnectionList, readConnections } from "../api.ts";
import { navigate } from "../router.tsx";
import { QuietButton, StepPage } from "../start/step.tsx";
import { Button, cardClass, secondaryClass } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { CLAUDE_CONNECTORS, HOW_TO_ADD } from "./claude.ts";
import { Connected } from "./connected.tsx";

/** Sayfa önde dururken bağlantının kurulup kurulmadığı bu arayla sorulur. */
const ASK_EVERY_MS = 10_000;

/** Her bağlantının son bağlandığı izin; hiç bağlanmamış olanlar yoktur. */
const connectedOf = ({ connections }: ConnectionList) => connections.flatMap(({ id, connected_since }) => (connected_since ? [`${id} ${connected_since}`] : []));

/**
 * Claude hesabı kullanmaya başladı mı. Bağlanana kadar arada bir sorulur; sekme arkadayken hiç sorulmaz, öne gelince hemen
 * sorulur (`useLoaded`). İzin verilmiş olması yetmez: Claude'un gerçekten bağlanması beklenir.
 *
 * @param fresh Yalnızca sayfa açıkken kurulan bağlantı sayılır; önceden bağlı olan kişi adımları görmeye gelmiştir.
 */
function useConnected(fresh: boolean) {
  const { data, error, reload } = useLoaded(readConnections);
  const [before, setBefore] = useState<string[]>();
  const now = data && connectedOf(data);
  if (now && !before) setBefore(fresh ? now : []);
  const connected = now !== undefined && before !== undefined && now.some((one) => !before.includes(one));
  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void reload(), ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [connected, reload]);
  return { connected, loading: data === undefined && error === undefined, unknown: data === undefined && error !== undefined, hadOne: fresh && before !== undefined && before.length > 0 };
}

type Props = {
  /** Bağlanan kişi Bugün'e geçer. */
  onFinished: () => void;
  onSkip: () => void;
  busy?: boolean;
  /** Sayfa ilk açılışta değil, sonradan açıldı. */
  later?: boolean;
};

/** Claude'u bağlamanın üç adımı. İlk açılışın son sayfasıdır, sonra Hesap'tan da açılır. */
export function ConnectStep({ onFinished, onSkip, busy, later = false }: Props) {
  const { connected, loading, unknown, hadOne } = useConnected(later);
  if (connected) return <Connected onFinished={onFinished} busy={busy} />;
  // Claude'dan gelip bağlanmış kişi ilk açılışta adımları bir an görüp kaybetmesin.
  if (loading) return null;
  return (
    <StepPage
      title="Claude’unu bağla"
      lead="Bir kez yapılır. Claude’un ücretsiz hesabı da olur. Bilgisayardan daha kolaydır; sonra telefonundaki Claude’da da çalışır."
      actions={
        <QuietButton onClick={onSkip} disabled={busy}>
          {hadOne ? "Hesaba dön" : "Sonra bağlarım"}
        </QuietButton>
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
        {unknown ? (
          <p className="text-muted">Bağlantının durumu şu an okunamıyor.</p>
        ) : (
          <p className="flex items-center gap-2 font-bold">
            <span className="size-[11px] shrink-0 rounded-full border-[2.5px] border-rest" />
            {hadOne ? "Claude zaten bağlı, yeni bağlantı bekleniyor" : "Bağlantı bekleniyor"}
          </p>
        )}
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
export const ConnectClaude = () => <ConnectStep later onFinished={() => navigate("/")} onSkip={() => navigate("/hesap", { replace: true })} />;
