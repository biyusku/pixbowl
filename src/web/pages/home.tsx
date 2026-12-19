import { useEffect, useState } from "react";
import { authClient } from "../auth-client.ts";
import { Button, Page } from "../ui.tsx";

export function Home() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    authClient.getSession().then(({ data }) => {
      if (data) setSignedIn(true);
      else location.replace("/giris");
    });
  }, []);

  async function signOut() {
    await authClient.signOut();
    location.assign("/giris");
  }

  if (!signedIn) return null;
  return (
    <Page title="Oturumun açık">
      <div className="rounded-2xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <p className="text-sm text-stone-600 dark:text-stone-400">Claude’a eklenecek bağlayıcı adresi</p>
        <code className="mt-1 block text-lg font-semibold break-all select-all">{location.origin}/mcp</code>
      </div>
      <p>Kayıt ve özet sayfaları sonraki parçalarda gelecek.</p>
      <Button secondary onClick={signOut}>
        Çıkış yap
      </Button>
    </Page>
  );
}
