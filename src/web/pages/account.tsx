import { useEffect, useState } from "react";
import { type Account as SignedIn, readAccount } from "../api.ts";
import { authClient } from "../auth-client.ts";
import { DeleteAccount, useReturnToDelete } from "../delete-account.tsx";
import { ErrorMessage } from "../form.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { install, useWayToInstall } from "../install.ts";
import { Link } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { Button, cardClass, ErrorText, PageHeader, SectionHeading } from "../ui.tsx";
import { useDownload } from "../use-download.ts";
import { useLoaded } from "../use-loaded.ts";
import { PrivacyLink } from "./privacy.tsx";

/** Karttaki dokunulur satır; yan yana gelince çizgiyle ayrılır. */
const rowsClass = `${cardClass} divide-y-[1.5px] divide-line px-4`;
const rowClass = "flex min-h-13 w-full items-center gap-2 py-1.5 text-left leading-tight font-semibold";
const rowNoteClass = "ml-auto text-right text-sm font-normal text-muted";

type Asked = { account: SignedIn; problem?: string };

export function Account() {
  const { data: account, error } = useLoaded(readAccount);
  const [asked, setAsked] = useState<Asked>();
  const [returned, forgetReturn] = useReturnToDelete();
  /** Silmek için yeniden girerken Google'da başka bir hesap seçildi: silinmek istenen, silinmeyen hesap. */
  const [kept, setKept] = useState<string>();

  useEffect(() => {
    if (!returned || !account) return;
    forgetReturn();
    if (returned.expected === account.email) setAsked({ account, problem: returned.problem });
    else setKept(returned.expected);
  }, [returned, account, forgetReturn]);
  return (
    <Shell>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2.5">
          <PageHeader title="Hesap" />
          {kept && account && (
            <ErrorText>
              Hiçbir şey silinmedi. Google’da {account.email} hesabını seçtin; {kept} hesabını silmek için çıkış yapıp onunla gir.
            </ErrorText>
          )}
          <div className={rowsClass}>
            <Who account={account} />
            {!account && error && (
              <p className="py-[13px] text-muted">
                <ErrorMessage error={error} reading />
              </p>
            )}
            <Link href="/gecmis" className={rowClass}>
              Geçmiş
              <span className={rowNoteClass}>Ne değişti, kim yaptı</span>
              <ChevronRightIcon />
            </Link>
          </div>
        </div>
        <ConnectorSection />
        <InstallSection />
        <Actions onDelete={account && (() => setAsked({ account }))} />
      </div>
      {asked && <DeleteAccount {...asked} onClose={() => setAsked(undefined)} />}
    </Shell>
  );
}

/** Hangi hesapta olduğu. Adı olmayan hesapta yalnızca e-posta. */
function Who({ account }: { account?: SignedIn }) {
  if (!account) return null;
  const [first, second] = account.name ? [account.name, account.email] : [account.email];
  return (
    <div className="flex min-h-[71px] flex-col justify-center py-[13px]">
      <p className="type-strong text-lg leading-tight wrap-anywhere">{first}</p>
      {second && <p className="text-[14.5px] text-muted wrap-anywhere">{second}</p>}
    </div>
  );
}

function ConnectorSection() {
  const address = `${location.origin}/mcp`;
  const [copied, setCopied] = useState<"yes" | "no">();

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  return (
    <section aria-labelledby="claude" className="flex flex-col gap-[11px]">
      <SectionHeading id="claude">Claude bağlantısı</SectionHeading>
      <div className={`${cardClass} flex flex-col gap-3 px-[18px] py-5`}>
        <p>Claude’a özel bağlayıcı olarak bu adres eklenir; ilk bağlanışta izin sorulur.</p>
        <code className="font-mono text-lg font-semibold break-all select-all">{address}</code>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button secondary className="" onClick={copy}>
            Adresi kopyala
          </Button>
          <p role="status" className="text-sm font-semibold">
            {copied === "yes" && "Kopyalandı."}
            {copied === "no" && "Kopyalanamadı; adresi seçip kopyala."}
          </p>
        </div>
      </div>
    </section>
  );
}

/** Hesapla ilgili işler: aydınlatma metni, verinin kopyası, çıkış, silme. */
function Actions({ onDelete }: { /** Hangi hesap olduğu okunana kadar yok. */ onDelete?: () => void }) {
  const { download, busy, error } = useDownload();
  const [signOutFailed, setSignOutFailed] = useState(false);

  async function signOut() {
    setSignOutFailed(false);
    // Ağ hatasında istemci fırlatır.
    const { error } = await authClient.signOut().catch(() => ({ error: true }));
    if (error) setSignOutFailed(true);
    else location.assign("/giris");
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className={rowsClass}>
        <PrivacyLink className={rowClass}>
          Gizlilik
          <span className={rowNoteClass}>Neyi, neden saklıyoruz</span>
          <ChevronRightIcon />
        </PrivacyLink>
        <button type="button" onClick={download} disabled={busy} className={rowClass}>
          Verilerimi indir
          <span className={rowNoteClass}>{busy ? "Hazırlanıyor…" : "Hepsi tek dosyada"}</span>
          <ChevronRightIcon />
        </button>
        <button type="button" onClick={signOut} className={rowClass}>
          Çıkış yap
        </button>
        <button type="button" onClick={onDelete} disabled={!onDelete} className={`${rowClass} text-over`}>
          Hesabı sil
        </button>
      </div>
      {error && (
        <ErrorText>
          <ErrorMessage error={error} reading />
        </ErrorText>
      )}
      {signOutFailed && <ErrorText>Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.</ErrorText>}
    </div>
  );
}

/** Telefona ekle: tarayıcı sunuyorsa düğme, iPhone'da yolu söyleyen cümle. Eklenmişse ya da yolu yoksa bölüm yoktur. */
function InstallSection() {
  const way = useWayToInstall();
  if (!way) return null;
  return (
    <section aria-labelledby="telefon" className="flex flex-col gap-[11px]">
      <SectionHeading id="telefon">Telefona ekle</SectionHeading>
      <div className={`${cardClass} flex flex-col items-start gap-3 px-[18px] py-5`}>
        {way === "offer" ? (
          <>
            <p>Ana ekrana eklenince adres çubuğu olmadan, uygulama gibi açılır.</p>
            <Button secondary className="" onClick={install}>
              Ana ekrana ekle
            </Button>
          </>
        ) : (
          <p>Paylaş’a, sonra “Ana Ekrana Ekle”ye dokun; adres çubuğu olmadan, uygulama gibi açılır.</p>
        )}
      </div>
    </section>
  );
}
