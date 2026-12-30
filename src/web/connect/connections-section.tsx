import { Fragment, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { ApiError, type Connection, type ConnectionList, disconnect, readConnections } from "../api.ts";
import { Dialog, ErrorMessage } from "../form.tsx";
import { addDays, shortDay } from "../format.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { Link } from "../router.tsx";
import { Button, cardClass, ErrorText, rowClass, rowsClass, SectionHeading } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";

/**
 * Hesap'taki bölüm: bağlı uygulamalar, son kullanımları ve bağlama sayfasının yolu. Yol bağlıyken de durur: bağlayıcıyı
 * asistanında silen ya da izin verip bağlanamamış kişi adresi yeniden arar.
 */
export function ConnectionsSection() {
  const { data, error, apply } = useLoaded(readConnections);
  const [asked, setAsked] = useState<Connection>();
  const remove = ({ id }: Connection) => apply((current) => ({ ...current, connections: current.connections.filter((item) => item.id !== id) }));

  return (
    <section aria-labelledby="baglanti" className="flex flex-col gap-[11px]">
      <SectionHeading id="baglanti">AI asistanı bağlantısı</SectionHeading>
      {data && (
        <div className={rowsClass}>
          {data.connections.map((connection) => (
            <Fragment key={connection.id}>
              <div className="flex min-h-[71px] flex-col justify-center py-[13px]">
                <p className="type-strong text-lg leading-tight wrap-anywhere">{connection.name} bağlı</p>
                <p className="text-[14.5px] text-muted">{usedText(connection, data.today)}</p>
              </div>
              <button type="button" aria-haspopup="dialog" onClick={() => setAsked(connection)} className={`${rowClass} text-over`}>
                Bağlantıyı kes
              </button>
            </Fragment>
          ))}
          <Link href={PAGE.connect} className={`${rowClass} justify-between`}>
            {data.connections.length === 0 ? "AI asistanını bağla" : "Bağlama adımları"}
            <ChevronRightIcon />
          </Link>
        </div>
      )}
      {!data && error && (
        <p className={`${cardClass} px-4 py-[13px] text-muted`}>
          <ErrorMessage error={error} reading />
        </p>
      )}
      {asked && <Disconnect connection={asked} onClose={() => setAsked(undefined)} onDone={() => remove(asked)} />}
    </section>
  );
}

function usedText({ last_used }: Connection, today: string): string {
  if (!last_used) return "Henüz kullanılmadı";
  const { day, time } = last_used;
  const name = day === today ? "bugün" : day === addDays(today, -1) ? "dün" : shortDay(day, today);
  return `Son kullanım ${name} ${time}`;
}

type Props = { connection: ConnectionList["connections"][number]; onClose: () => void; onDone: () => void };

function Disconnect({ connection: { id, name }, onClose, onDone }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function cut() {
    setBusy(true);
    setError(undefined);
    try {
      await disconnect(id);
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) return location.replace(PAGE.signIn);
      // Bağlantı yoksa başka bir sekmede kesilmiştir; istenen olmuş.
      if (failure.status !== 404) {
        setBusy(false);
        return setError(failure);
      }
    }
    onDone();
    onClose();
  }

  return (
    <Dialog title="Bağlantıyı kes" onClose={onClose}>
      <p className="px-1">
        {name} artık günlüğünü, hedeflerini ve beden bilgilerini göremez, değiştiremez. Yazılmış kayıtların durur. Yeniden bağlarken izin baştan
        sorulur.
      </p>
      {error && (
        <ErrorText>
          <ErrorMessage error={error} />
        </ErrorText>
      )}
      <Button danger onClick={cut} disabled={busy}>
        Bağlantıyı kes
      </Button>
      <button type="button" onClick={onClose} className="min-h-12 rounded-control text-base font-bold">
        Vazgeç
      </button>
    </Dialog>
  );
}
