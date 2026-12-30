import { PAGE } from "../../server/http/pages.ts";
import { cardClass, Page, secondaryClass } from "../ui.tsx";

export function ErrorPage() {
  // Adresteki açıklamayı herkes yazabilir; yalnızca kod biçimindeki değer gösterilir.
  const code = new URLSearchParams(location.search).get("error");
  return (
    <Page title="Bir şeyler ters gitti">
      <div className={`${cardClass} flex flex-col gap-2 px-[18px] py-5`}>
        <p>İşlem tamamlanamadı. Uygulamadan yeniden bağlanmayı dene.</p>
        {code && /^[a-z_]{1,64}$/i.test(code) && (
          <p className="text-sm text-muted">
            Hata kodu: <code className="font-mono">{code}</code>
          </p>
        )}
      </div>
      <a className={secondaryClass} href={PAGE.today}>
        Ana sayfaya dön
      </a>
    </Page>
  );
}
