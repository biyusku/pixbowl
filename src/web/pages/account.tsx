import { useState } from "react";
import { authClient } from "../auth-client.ts";
import { Shell } from "../shell.tsx";
import { Button, cardClass, labelClass, PageHeader, SectionHeading } from "../ui.tsx";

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
      <div className="flex flex-col gap-8">
        <PageHeader title="Hesap" />
        <section aria-labelledby="claude" className="flex flex-col gap-3.5">
          <SectionHeading id="claude">Claude bağlantısı</SectionHeading>
          <div className={`${cardClass} flex flex-col gap-3 px-[18px] py-5`}>
            <p className={labelClass}>Bağlayıcı adresi</p>
            <code className="font-mono text-lg font-semibold break-all select-all">{address}</code>
            <p className="text-sm text-muted">Claude’a özel bağlayıcı olarak bu adres eklenir; ilk bağlanışta izin sorulur.</p>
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
        <section aria-labelledby="oturum" className="flex flex-col gap-3.5">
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
