import { useState } from "react";
import { authClient } from "../auth-client.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { install, useWayToInstall } from "../install.ts";
import { Link } from "../router.tsx";
import { Shell } from "../shell.tsx";
import { Button, cardClass, PageHeader, SectionHeading } from "../ui.tsx";

export function Account() {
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

  async function signOut() {
    await authClient.signOut();
    location.assign("/giris");
  }

  return (
    <Shell>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2.5">
          <PageHeader title="Hesap" />
          <div className={`${cardClass} px-4 py-1`}>
            <Link href="/gecmis" className="flex min-h-12 items-center gap-2 py-1.5">
              <span className="mr-auto leading-tight font-semibold">Geçmiş</span>
              <span className="text-right text-sm text-muted">Ne değişti, kim yaptı</span>
              <ChevronRightIcon />
            </Link>
          </div>
        </div>
        <InstallSection />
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
        <section aria-labelledby="oturum" className="flex flex-col gap-[11px]">
          <SectionHeading id="oturum">Oturum</SectionHeading>
          <div className={`${cardClass} flex flex-col items-start gap-3 px-[18px] py-5`}>
            <p>Bu cihazda açık. Çıkınca yeniden passkey ile girersin.</p>
            <Button secondary className="" onClick={signOut}>
              Çıkış yap
            </Button>
          </div>
        </section>
      </div>
    </Shell>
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
