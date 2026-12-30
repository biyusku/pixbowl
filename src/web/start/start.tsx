import { useEffect, useState } from "react";
import { PAGE } from "../../server/http/pages.ts";
import { ApiError, finishStep, readStart, type Start } from "../api.ts";
import { isConnecting } from "../assistant-request.ts";
import { ConnectStep } from "../connect/connect-step.tsx";
import { ErrorMessage } from "../form.tsx";
import { navigate, withSearch } from "../router.tsx";
import { ErrorText, Page } from "../ui.tsx";
import { ConsentStep } from "./consent-step.tsx";
import { TargetSetup } from "./target-setup.tsx";

/**
 * İlk açılış: kişi nerede kaldıysa o sayfa. Nerede kaldığını sunucu bilir, yarıda bırakan ertesi gün oradan sürer.
 * Asistanını bağlarken gelen kişi yalnızca rızayı görür; adresteki imzalı istekle izin ekranına döner.
 */
export function StartPage() {
  const [start, setStart] = useState<Start>();
  const [error, setError] = useState<ApiError>();

  useEffect(() => {
    readStart().then(setStart, (failure: unknown) => {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) location.replace(withSearch(PAGE.signIn));
      else setError(failure);
    });
  }, []);

  const consented = start?.consent === "given";
  const leaveTo = !consented ? null : isConnecting() ? withSearch(PAGE.consent) : start.step === "done" ? PAGE.today : null;
  useEffect(() => {
    if (leaveTo) navigate(leaveTo, { replace: true });
  }, [leaveTo]);

  if (error) {
    return (
      <Page title="Sayfa açılamadı">
        <ErrorText>
          <ErrorMessage error={error} reading />
        </ErrorText>
      </Page>
    );
  }
  if (!start || leaveTo) return null;
  if (!consented) return <ConsentStep outdated={start.consent === "outdated"} onGiven={setStart} />;
  const finish = async () => setStart(await finishStep(start.step));
  const pass = () => void finish().catch(setError);
  if (start.step === "connect") return <ConnectStep onFinished={pass} onSkip={pass} />;
  return <TargetSetup onFinished={finish} skip={{ text: "Şimdilik geç", act: pass }} />;
}
