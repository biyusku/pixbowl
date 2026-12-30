import { type ReactNode, useEffect, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { type Connection, readConnections } from "../api.ts";
import { ASSISTANTS } from "../assistants.ts";
import { Segmented } from "../form.tsx";
import { navigate } from "../router.tsx";
import { QuietButton, StepPage } from "../start/step.tsx";
import { Button, cardClass, secondaryClass } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { Connected } from "./connected.tsx";

/** Sayfa önde dururken bağlantının kurulup kurulmadığı bu arayla sorulur. */
const ASK_EVERY_MS = 10_000;

const NAMES = { claude: ASSISTANTS.claude.name, chatgpt: ASSISTANTS.chatgpt.name };

/** Uygulamanın o izinle kurduğu bağlantı: yeniden izin verilip bağlanınca yenidir. */
const linkOf = ({ id, connected_since }: Connection) => `${id} ${connected_since}`;
/** "Claude", "Claude ve ChatGPT". */
const inWords = (connections: Connection[]) => new Intl.ListFormat("tr").format(connections.map(({ name }) => name));

/**
 * Hesabı kullanmaya başlayan asistan. Seçili olan aranmaz, hangisi bağlanırsa odur. Bağlanana kadar arada bir sorulur; sekme arkadayken hiç sorulmaz, öne gelince hemen
 * sorulur (`useLoaded`). İzin verilmiş olması yetmez, gerçekten bağlanması beklenir.
 *
 * @param fresh Yalnızca sayfa açıkken kurulan bağlantı sayılır; önceden bağlı olan kişi adımları görmeye gelmiştir.
 */
function useConnected(fresh: boolean) {
  const { data, error, reload } = useLoaded(readConnections);
  const [before, setBefore] = useState<Connection[]>();
  const now = data?.connections.filter(({ connected_since }) => connected_since !== null);
  if (now && !before) setBefore(fresh ? now : []);
  const connected = before && now?.find((one) => !before.some((old) => linkOf(old) === linkOf(one)));
  useEffect(() => {
    if (connected) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void reload(), ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [connected, reload]);
  return { connected, loading: data === undefined && error === undefined, unknown: data === undefined && error !== undefined, before: fresh ? (before ?? []) : [] };
}

type Props = {
  /** Bağlanan kişi Bugün'e geçer. */
  onFinished: () => void;
  onSkip: () => void;
  busy?: boolean;
  /** Sayfa ilk açılışta değil, sonradan açıldı. */
  later?: boolean;
};

/** Asistanı bağlamanın üç adımı. İlk açılışın son sayfasıdır, sonra Hesap'tan da açılır. */
export function ConnectStep({ onFinished, onSkip, busy, later = false }: Props) {
  const { connected, loading, unknown, before } = useConnected(later);
  const [chosen, setChosen] = useState<keyof typeof NAMES>("claude");
  if (connected) return <Connected name={connected.name} onFinished={onFinished} busy={busy} />;
  // Asistanından gelip bağlanmış kişi ilk açılışta adımları bir an görüp kaybetmesin.
  if (loading) return null;
  const hadOne = before.length > 0;
  const { name, add } = ASSISTANTS[chosen];
  return (
    <StepPage
      title="AI asistanını bağla"
      lead="Bir kez yapılır. Bilgisayardan daha kolaydır."
      actions={
        <QuietButton onClick={onSkip} disabled={busy}>
          {hadOne ? "Hesaba dön" : "Sonra bağlarım"}
        </QuietButton>
      }
    >
      <Segmented label="Asistan" hideLabel options={NAMES} value={chosen} onChange={setChosen} />
      <ol className={`${cardClass} mt-3 divide-y divide-line px-4`}>
        <Step number={1} name="Bu adresi kopyala">
          <Address />
        </Step>
        <Step number={2} name={add.step}>
          <p className="text-[15px] text-muted">{add.how}</p>
          <a href={add.url} target="_blank" rel="noopener" className={`${secondaryClass} max-w-full`}>
            {add.open}<span className="sr-only"> (yeni sekmede)</span>
          </a>
          <p className="text-[15px] text-muted">{add.note}</p>
        </Step>
        <Step number={3} name="İzin ver">
          <p className="text-[15px] text-muted">{name} seni buraya getirir. Aynı hesapla gir ve izin ver.</p>
        </Step>
      </ol>
      <div role="status" className="mt-[18px] flex min-h-6 flex-col items-center gap-2 text-center">
        {unknown ? (
          <p className="text-muted">Bağlantının durumu şu an okunamıyor.</p>
        ) : (
          <p className="flex items-center gap-2 font-bold">
            <span className="size-[11px] shrink-0 rounded-full border-[2.5px] border-rest" />
            {hadOne ? `${inWords(before)} zaten bağlı, yeni bağlantı bekleniyor` : "Bağlantı bekleniyor"}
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
export const ConnectAssistant = () => <ConnectStep later onFinished={() => navigate(PAGE.today)} onSkip={() => navigate(PAGE.account, { replace: true })} />;
