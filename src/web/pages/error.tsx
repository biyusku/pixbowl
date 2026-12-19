import { linkClass, Page } from "../ui.tsx";

export function ErrorPage() {
  // Adresteki açıklamayı herkes yazabilir; yalnızca kod biçimindeki değer gösterilir.
  const code = new URLSearchParams(location.search).get("error");
  return (
    <Page title="Bir şeyler ters gitti">
      <p>İşlem tamamlanamadı. Uygulamadan yeniden bağlanmayı dene.</p>
      {code && /^[a-z_]{1,64}$/i.test(code) && (
        <p className="text-sm text-muted">
          Hata kodu: <code>{code}</code>
        </p>
      )}
      <a className={linkClass} href="/">
        Ana sayfa
      </a>
    </Page>
  );
}
