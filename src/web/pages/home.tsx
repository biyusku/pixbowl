import { useEffect, useState } from "react";
import { authClient } from "../auth-client.ts";
import { Button, cardClass, Page } from "../ui.tsx";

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
      <div className={`${cardClass} p-4`}>
        <p className="text-sm text-muted">Claude’a eklenecek bağlayıcı adresi</p>
        <code className="mt-1 block text-lg font-semibold break-all select-all">{location.origin}/mcp</code>
      </div>
      <p>Kayıt ve özet sayfaları sonraki parçalarda gelecek.</p>
      <Button secondary onClick={signOut}>
        Çıkış yap
      </Button>
    </Page>
  );
}
