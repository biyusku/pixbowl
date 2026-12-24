import { BACKUP_DAYS } from "../server/legal/notice.ts";
import { deleteAccount } from "./api.ts";
import { AccountName, formClass, PasswordField, useCredentials } from "./credentials.tsx";
import { Dialog, ErrorMessage } from "./form.tsx";
import { Button, ErrorText } from "./ui.tsx";
import { useDownload } from "./use-download.ts";

/** @param email Pencere açıldığı andaki hesap. Pencere açıkken değişmez; oturum değişirse sunucu silmez. */
export function DeleteAccount({ email, onClose }: { email: string; onClose: () => void }) {
  const { download, busy: downloading, error: downloadError } = useDownload();
  const { submit, busy, problemAt, general } = useCredentials<"password">(async ({ password }) => {
    await deleteAccount(email, password);
    location.replace("/giris?silindi");
  });
  return (
    <Dialog title="Hesabı sil" onClose={onClose}>
      <p className="px-1">
        <strong className="font-bold wrap-anywhere">{email}</strong> hesabındaki kayıtlar, besinler, hedefler ve geçmiş siteden hemen silinir,
        Claude’un erişimi kapanır. Yedeklerden en geç {BACKUP_DAYS} gün içinde silinir. Bu işlem geri alınamaz.
      </p>
      {downloadError && (
        <ErrorText>
          <ErrorMessage error={downloadError} reading />
        </ErrorText>
      )}
      <button type="button" onClick={download} disabled={downloading} className="min-h-12 rounded-control font-bold text-ember-text">
        {downloading ? "Hazırlanıyor…" : "Önce verilerimi indir"}
      </button>
      <form onSubmit={submit} noValidate method="post" className={formClass}>
        {general}
        <AccountName email={email} />
        <PasswordField problem={problemAt("password")} />
        <Button danger type="submit" disabled={busy}>
          Hesabı kalıcı olarak sil
        </Button>
      </form>
      <button type="button" onClick={onClose} className="min-h-12 rounded-control text-base font-bold">
        Vazgeç
      </button>
    </Dialog>
  );
}
