import { useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { readAccount } from "../api.ts";
import { ChangePassword } from "../change-password.tsx";
import { ConnectionsSection } from "../connect/connections-section.tsx";
import { DeleteAccount } from "../delete-account.tsx";
import { ErrorMessage } from "../form.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { install, useWayToInstall } from "../install.ts";
import { Link } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { SIGN_OUT_FAILED, useSignOut } from "../sign-out.ts";
import { Button, cardClass, ErrorText, PageHeader, RowText, rowClass, rowsClass, SectionHeading } from "../ui.tsx";
import { useDownload } from "../use-download.ts";
import { useLoaded } from "../use-loaded.ts";
import { PrivacyLink } from "./privacy.tsx";

export function Account() {
  const { data: account, error } = useLoaded(readAccount);
  /** Açık pencere ve açıldığı andaki hesap. */
  const [asked, setAsked] = useState<{ about: "password" | "delete"; email: string }>();
  const [changed, setChanged] = useState(false);
  const ask = (about: "password" | "delete") =>
    account &&
    (() => {
      setChanged(false);
      setAsked({ about, email: account.email });
    });
  const close = () => setAsked(undefined);
  return (
    <Shell beforeConsent>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2.5">
          <PageHeader title="Hesap" />
          <div className={rowsClass}>
            {account && <p className="flex min-h-[71px] items-center py-[13px] type-strong text-lg leading-tight wrap-anywhere">{account.email}</p>}
            {!account && error && (
              <p className="py-[13px] text-muted">
                <ErrorMessage error={error} reading />
              </p>
            )}
            <Link href={PAGE.history} className={rowClass}>
              <RowText note="Ne değişti, kim yaptı">Geçmiş</RowText>
              <ChevronRightIcon />
            </Link>
          </div>
        </div>
        <ConnectionsSection />
        <InstallSection />
        <Actions onPassword={ask("password")} onDelete={ask("delete")} changed={changed} />
      </div>
      {asked?.about === "delete" && <DeleteAccount email={asked.email} onClose={close} />}
      {asked?.about === "password" && (
        <ChangePassword
          email={asked.email}
          onChanged={() => {
            close();
            setChanged(true);
          }}
          onClose={close}
        />
      )}
    </Shell>
  );
}

type ActionsProps = {
  /** Hangi hesap olduğu okunana kadar yok; `onDelete` de öyle. */
  onPassword?: () => void;
  onDelete?: () => void;
  /** Parola az önce değişti. */
  changed: boolean;
};

/** Hesapla ilgili işler: aydınlatma metni, verinin kopyası, parola, çıkış, silme. */
function Actions({ onPassword, onDelete, changed }: ActionsProps) {
  const { download, busy, error } = useDownload();
  const { signOut, failed } = useSignOut();

  return (
    <div className="flex flex-col gap-2.5">
      <div className={rowsClass}>
        <PrivacyLink className={rowClass}>
          <RowText note="Neyi, neden saklıyoruz">Gizlilik</RowText>
          <ChevronRightIcon />
        </PrivacyLink>
        <button type="button" onClick={download} disabled={busy} className={rowClass}>
          <RowText note={busy ? "Hazırlanıyor…" : "Hepsi tek dosyada"}>Verilerimi indir</RowText>
          <ChevronRightIcon />
        </button>
        <button type="button" onClick={onPassword} disabled={!onPassword} className={rowClass}>
          <RowText note={<span role="status">{changed && "Parolan değişti."}</span>}>Parolayı değiştir</RowText>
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
      {failed && <ErrorText>{SIGN_OUT_FAILED}</ErrorText>}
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
