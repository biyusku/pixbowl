import { type SubmitEvent, useState } from "react";
import { CONSENT_VERSION, DECLARATIONS } from "../../server/legal/consent.ts";
import { NOTICE_VERSION } from "../../server/legal/notice.ts";
import { giveConsent, type Start } from "../api.ts";
import { Check, GeneralProblems, problemsOf } from "../form.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { PrivacyLink } from "../pages/privacy.tsx";
import { Link } from "../router.tsx";
import { SIGN_OUT_FAILED, useSignOut } from "../sign-out.ts";
import { cardClass, ErrorText, linkClass, noteClass, rowClass, rowNoteClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { QuietButton, StepButton, StepPage } from "./step.tsx";

/**
 * Aydınlatma, yaş beyanı ve açık rıza. Metin okunur, rıza ayrıca verilir: kutular ayrıdır, boş başlar ve hiçbiri metnin
 * okunduğunu söylemez. `outdated`: kişi eskiden rıza vermiş, metin sonra değişmiş.
 */
export function ConsentStep({ outdated, onGiven }: { outdated: boolean; onGiven: (start: Start) => void }) {
  const [checked, setChecked] = useState({ adult: false, health_data: false });
  const { submit, busy, error } = useSubmit(async (body: Parameters<typeof giveConsent>[0]) => onGiven(await giveConsent(body)));
  const { signOut, failed } = useSignOut();
  const { adult, health_data } = checked;

  function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adult && health_data) void submit({ adult, health_data, consent_version: CONSENT_VERSION, notice_version: NOTICE_VERSION }, (body) => body);
  }

  return (
    <form onSubmit={send}>
      <StepPage
        title={outdated ? "Metin yenilendi" : "Başlamadan önce"}
        lead={
          outdated
            ? "Verinle ne yaptığımızı anlatan metin değişti. Devam etmek için yeniden iznin gerekiyor."
            : "Boyunu, kilonu ve yediklerini saklayacağız. Bunlar sağlık verisi olduğu için önce iznin gerekiyor."
        }
        actions={
          <>
            {/* Sayfa açıkken metin değişmişse kişi yenisini görmeden rıza veremez. */}
            {error && (error.status === 409 ? <ErrorText>Metin az önce değişti. Sayfayı yenileyip yeniden oku.</ErrorText> : <GeneralProblems problems={problemsOf(error, []).general} />)}
            {failed && <ErrorText>{SIGN_OUT_FAILED}</ErrorText>}
            <StepButton disabled={!adult || !health_data || busy}>Devam et</StepButton>
            <QuietButton onClick={signOut}>Vazgeç ve çık</QuietButton>
          </>
        }
      >
        <div className={`${cardClass} px-4`}>
          <PrivacyLink className={rowClass}>
            <span className="flex min-w-0 grow flex-wrap items-center gap-x-2">
              Aydınlatma metni
              <span className={rowNoteClass}>Neyi, neden saklıyoruz</span>
            </span>
            <ChevronRightIcon />
          </PrivacyLink>
        </div>
        <div className={`${cardClass} mt-3.5 divide-y-[1.5px] divide-line px-4`}>
          {(["adult", "health_data"] as const).map((name) => (
            <Check key={name} statement label={DECLARATIONS[name]} checked={checked[name]} onChange={(value) => setChecked((current) => ({ ...current, [name]: value }))} />
          ))}
        </div>
        <p className={`${noteClass} mt-3`}>
          İznini geri almak istersen{" "}
          <Link href="/hesap" className={linkClass}>
            Hesap’tan
          </Link>{" "}
          hesabını silersin, bütün verin gider.
        </p>
      </StepPage>
    </form>
  );
}
