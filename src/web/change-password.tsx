import { changePassword } from "./api.ts";
import { AccountName, formClass, PasswordField, SubmitButton, useCredentials } from "./credentials.tsx";
import { Dialog } from "./form.tsx";

/** @param email Pencere açıldığı andaki hesap; oturum o arada değişirse sunucu parolaya dokunmaz. */
export function ChangePassword({ email, onChanged, onClose }: { email: string; onChanged: () => void; onClose: () => void }) {
  const { submit, busy, problemAt, general } = useCredentials<"current_password" | "new_password">(async ({ current_password, new_password }) => {
    await changePassword(email, { current_password, new_password });
    onChanged();
  });
  return (
    <Dialog title="Parolayı değiştir" onClose={onClose}>
      <p className="px-1">Öteki cihazlardaki oturumların kapanır, burada açık kalırsın. AI asistanının bağlantısı sürer.</p>
      <form onSubmit={submit} noValidate method="post" className={formClass}>
        {general}
        <AccountName email={email} />
        <PasswordField label="Şimdiki parola" name="current_password" focused problem={problemAt("password")} />
        <PasswordField label="Yeni parola" name="new_password" isNew help="En az 8 karakter." problem={problemAt("new_password")} />
        <SubmitButton busy={busy}>Parolayı değiştir</SubmitButton>
      </form>
    </Dialog>
  );
}
