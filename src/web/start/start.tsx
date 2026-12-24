import { useEffect, useState } from "react";
import { ApiError, readStart, type Start } from "../api.ts";
import { ErrorMessage } from "../form.tsx";
import { isFromClaude } from "../google-sign-in.tsx";
import { navigate } from "../router.tsx";
import { ErrorText, Page } from "../ui.tsx";
import { ConsentStep } from "./consent-step.tsx";

/**
 * İlk açılış: kişi nerede kaldıysa o sayfa. Nerede kaldığını sunucu bilir, yarıda bırakan ertesi gün oradan sürer.
 * Claude'u bağlarken gelen kişi yalnızca rızayı görür; adresteki imzalı istekle izin ekranına döner.
 */
export function StartPage() {
  const [start, setStart] = useState<Start>();
  const [error, setError] = useState<ApiError>();

  useEffect(() => {
    readStart().then(setStart, (failure: unknown) => {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) location.replace(`/giris${location.search}`);
      else setError(failure);
    });
  }, []);

  const finished = start?.consent === "given";
  useEffect(() => {
    if (finished) navigate(isFromClaude() ? `/onay${location.search}` : "/", { replace: true });
  }, [finished]);

  if (error) {
    return (
      <Page title="Sayfa açılamadı">
        <ErrorText>
          <ErrorMessage error={error} reading />
        </ErrorText>
      </Page>
    );
  }
  if (!start || finished) return null;
  return <ConsentStep outdated={start.consent === "outdated"} onGiven={setStart} />;
}
