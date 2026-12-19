import { authClient } from "../auth-client.ts";
import { Shell } from "../shell.tsx";
import { Button, cardClass, titleClass } from "../ui.tsx";

export function Account() {
  async function signOut() {
    await authClient.signOut();
    location.assign("/giris");
  }

  return (
    <Shell>
      <div className="flex flex-col gap-6 pt-2">
        <h1 className={titleClass}>Hesap</h1>
        <div className={`${cardClass} p-4`}>
          <p className="text-sm text-muted">Claude’a eklenecek bağlayıcı adresi</p>
          <code className="mt-1 block text-lg font-semibold break-all select-all">{location.origin}/mcp</code>
        </div>
        <Button secondary onClick={signOut}>
          Çıkış yap
        </Button>
      </div>
    </Shell>
  );
}
