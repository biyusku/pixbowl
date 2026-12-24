import { type ReactNode, type SubmitEvent, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "./api.ts";
import { primaryClass } from "./ui.tsx";

/*
 * E-posta ve parola yazılan formların parçaları: giriş, hesap açma, parola değiştirme, hesap silme (docs/tasarim.md).
 * Kutular parola yöneticilerinin doldurabildiği sıradan kutulardır, değerleri gönderilirken formdan okunur. Neyin geçersiz
 * olduğuna sunucu karar verir; iletisi olduğu gibi gösterilir.
 */

type Failure = { error: ApiError; /** Aynı hata yinelenince de odak iletiye gitsin. */ attempt: number };

/** Gönderilen form. Hata gelince yazılanlar durur, odak iletiye gider. */
export function useCredentials<Name extends string>(send: (values: Record<Name, string>) => Promise<void>, arrivedWith?: string) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [arrived, setArrived] = useState(arrivedWith);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<Name, string>;
    setBusy(true);
    setArrived(undefined);
    try {
      await send(values);
      // Başka sayfaya geçiliyor; düğme o sırada yeniden basılabilir olmasın.
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code === "unauthorized") return location.replace("/giris");
      setFailure((last) => ({ error, attempt: (last?.attempt ?? 0) + 1 }));
      setBusy(false);
    }
  }

  const error = busy ? undefined : failure?.error;
  /** Alanın kendi iletisi. `more`: iletinin yanına yapılacak iş. */
  const problemAt = (field: string, more?: (code: string | undefined) => ReactNode) =>
    error?.field === field && (
      <Problem key={failure?.attempt}>
        {error.message}
        {more?.(error.code)}
      </Problem>
    );
  /** Belli bir alanın olmayan ileti, kutuların üstünde. */
  const general = error && !error.field ? (
    <Problem key={failure?.attempt}>{error.status === 0 ? `${error.message} Bağlantını denetleyip yeniden dene.` : error.message}</Problem>
  ) : (
    arrived !== undefined && <Problem>{arrived}</Problem>
  );
  return { submit, busy, problemAt, general };
}

/** Ne olduğunu söyleyen kutu; çıkınca odağı alır, ekran okuyucu okur. */
function Problem({ children }: { children: ReactNode }) {
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <p ref={box} role="alert" tabIndex={-1} className="rounded-control border-[1.5px] border-over px-4 py-3 text-[0.9375rem] leading-[1.4] font-semibold text-over">
      {children}
    </p>
  );
}

type BoxProps = { label: string; name: string; help?: string; problem?: ReactNode; children: (id: string, describedBy: string) => ReactNode };

function CredentialBox({ label, help, problem, children }: Omit<BoxProps, "name">) {
  const id = useId();
  return (
    <div className="grid grid-cols-1 gap-3.5">
      <div>
        <label htmlFor={id} className="block text-[0.9375rem] font-bold">
          {label}
        </label>
        <div
          className={`mt-1.5 flex min-h-[54px] items-center rounded-2xl border-[1.5px] bg-card pr-1.5 pl-4 outline-offset-2 has-[input:focus-visible]:outline-[2.5px] has-[input:focus-visible]:outline-ink has-[input:focus-visible]:outline-solid ${problem ? "border-over" : "border-rest"}`}
        >
          {children(id, `${id}-not`)}
        </div>
        {help && (
          <p id={`${id}-not`} className="mt-1.5 text-sm leading-[1.35] text-muted">
            {help}
          </p>
        )}
      </div>
      {problem}
    </div>
  );
}

const typedClass = "min-h-12 min-w-0 flex-1 bg-transparent text-[1.0625rem] focus-visible:outline-none";

/** Yazılan e-posta; giriş ile hesap açma arasında geçen kişi yeniden yazmaz. Adrese ve depolamaya yazılmaz. */
let typedEmail = "";

export function EmailField({ help, problem }: { help?: string; problem?: ReactNode }) {
  return (
    <CredentialBox label="E-posta" help={help} problem={problem}>
      {(id, helpId) => (
        <input
          id={id}
          name="email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={typedEmail}
          onChange={(event) => void (typedEmail = event.target.value)}
          aria-invalid={Boolean(problem)}
          aria-describedby={help ? helpId : undefined}
          className={typedClass}
        />
      )}
    </CredentialBox>
  );
}

/** Parola yöneticisi hangi hesabın parolası olduğunu bundan anlar; görünmez. */
export const AccountName = ({ email }: { email: string }) => <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />;

type PasswordProps = { label?: string; name?: string; /** Yeni belirlenen parola: yöneticiler öneri sunar. */ isNew?: boolean; help?: string; problem?: ReactNode; /** Pencere açılınca yazmaya buradan başlanır. */ focused?: boolean };

export function PasswordField({ label = "Parola", name = "password", isNew = false, help, problem, focused = false }: PasswordProps) {
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focused) input.current?.focus();
  }, [focused]);
  return (
    <CredentialBox label={label} help={help} problem={problem}>
      {(id, helpId) => (
        <>
          <input
            ref={input}
            id={id}
            name={name}
            type={shown ? "text" : "password"}
            autoComplete={isNew ? "new-password" : "current-password"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={Boolean(problem)}
            aria-describedby={help ? helpId : undefined}
            className={typedClass}
          />
          <button
            type="button"
            aria-label={`${label}: ${shown ? "Gizle" : "Göster"}`}
            aria-controls={id}
            onClick={() => setShown(!shown)}
            className="min-h-12 min-w-12 rounded-control px-2.5 text-[0.9375rem] font-bold"
          >
            {shown ? "Gizle" : "Göster"}
          </button>
        </>
      )}
    </CredentialBox>
  );
}

export const formClass = "grid grid-cols-1 gap-3.5";

/** Formun işi; Enter da buna basar. */
export const SubmitButton = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <button type="submit" disabled={busy} className={`${primaryClass} mt-1 w-full disabled:opacity-60`}>
    {children}
  </button>
);
