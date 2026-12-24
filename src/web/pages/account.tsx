import { useState } from "react";
import { ApiError, readAccount, readExport } from "../api.ts";
import { authClient } from "../auth-client.ts";
import { ErrorMessage } from "../form.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { install, useWayToInstall } from "../install.ts";
import { Link } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { Button, cardClass, ErrorText, PageHeader, SectionHeading } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";

/** Karttaki dokunulur satır; yan yana gelince çizgiyle ayrılır. */
const rowsClass = `${cardClass} divide-y-[1.5px] divide-line px-4`;
const rowClass = "flex min-h-13 w-full items-center gap-2 py-1.5 text-left leading-tight font-semibold";
const rowNoteClass = "ml-auto text-right text-sm font-normal text-muted";

export function Account() {
  return (
    <Shell>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2.5">
          <PageHeader title="Hesap" />
          <div className={rowsClass}>
            <Who />
            <Link href="/gecmis" className={rowClass}>
              Geçmiş
              <span className={rowNoteClass}>Ne değişti, kim yaptı</span>
              <ChevronRightIcon />
            </Link>
          </div>
        </div>
        <ConnectorSection />
        <InstallSection />
        <Actions />
      </div>
    </Shell>
  );
}

/** Hangi hesapta olduğu. Adı olmayan hesapta yalnızca e-posta. */
function Who() {
  const { data: account, error } = useLoaded(readAccount);
  return (
    <div className="flex min-h-[71px] flex-col justify-center py-[13px]">
      {account?.name && <p className="type-strong text-lg leading-tight wrap-anywhere">{account.name}</p>}
      {account && <p className={account.name ? "text-[14.5px] text-muted wrap-anywhere" : "type-strong text-lg leading-tight wrap-anywhere"}>{account.email}</p>}
      {!account && error && (
        <p className="text-muted">
          <ErrorMessage error={error} reading />
        </p>
      )}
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

/** Hesapla ilgili işler: verinin kopyası, çıkış. */
function Actions() {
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
        <button type="button" onClick={download} disabled={busy} className={rowClass}>
          Verilerimi indir
          <span className={rowNoteClass}>{busy ? "Hazırlanıyor…" : "Hepsi tek dosyada"}</span>
          <ChevronRightIcon />
        </button>
        <button type="button" onClick={signOut} className={rowClass}>
          Çıkış yap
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

/** Verinin dosyasını alır ve tarayıcıya kaydettirir. Bağlantı yerine istek: hata olursa sayfada söylenebilsin. */
function useDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function download() {
    setBusy(true);
    setError(undefined);
    try {
      save(await readExport());
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) location.assign("/giris");
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return { download, busy, error };
}

function save(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  // Kaydetme sürerken adres geçerli kalmalı; iPhone önce kişiye sorar.
  setTimeout(() => URL.revokeObjectURL(link.href), 5 * 60_000);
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
