import { useEffect } from "react";
import { PAGE, type PagePath } from "../../server/http/pages.ts";
import { getTargetList, type ProfileAnswer, readProfile, type TargetList } from "../api.ts";
import { Failed, Loading } from "../page-state.tsx";
import { navigate, useAddress } from "../router.tsx";
import { useLoaded } from "../use-loaded.ts";
import { ProfileStep } from "./profile-step.tsx";
import { type Suggested, TargetsStep } from "./targets-step.tsx";

async function load() {
  const [{ targets }, answer] = await Promise.all([getTargetList(), readProfile()]);
  return { targets, answer };
}

const isSuggested = (answer: ProfileAnswer): answer is Suggested => answer.suggestion !== null && answer.reference_values !== null && answer.basis !== null;
export const hasTarget = (nutrients: { target: TargetList["targets"][number]["target"] }[]) => nutrients.some(({ target }) => target !== null);

type Props = { /** Hedefler yazıldı ya da zaten vardı. */ onFinished: () => Promise<void>; skip: { text: string; act: () => void } };

/**
 * Profil sayfası, sonra ondan hesaplanan hedefler. Bilgileri tam olan kişi doğrudan ikincisini görür; adresteki `profile`
 * onu birinciye götürür, böylece tarayıcının geri tuşu da bir önceki sayfaya döner. Bir hedefi bile olan kişiye
 * sorulmaz: kendi koyduklarının üstüne yazılmasın.
 */
export function TargetSetup({ onFinished, skip }: Props) {
  const { data, error, reload, apply } = useLoaded(load);
  const { pathname, searchParams } = useAddress();
  const page = pathname as PagePath;
  const already = data !== undefined && hasTarget(data.targets);
  useEffect(() => {
    if (already) void onFinished();
    // Yalnızca sayfa açılırken bakılır; `onFinished` her çizimde yenidir.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [already]);

  if (!data || already) {
    return (
      <main className="mx-auto w-full max-w-md px-4 pt-[max(0.625rem,env(safe-area-inset-top))]">
        {error && !data ? <Failed title="Sayfa açılamadı" error={error} onRetry={reload} /> : <Loading />}
      </main>
    );
  }
  const { answer, targets } = data;
  const profilePage = `${page}?profile` as const;
  if (searchParams.has("profile") || !isSuggested(answer)) {
    return (
      <ProfileStep
        profile={answer.profile}
        skip={skip}
        onSaved={(answer) => {
          apply((current) => ({ ...current, answer }));
          navigate(profilePage, { replace: true });
          navigate(page);
        }}
      />
    );
  }
  return <TargetsStep answer={answer} nutrients={targets} onBack={() => navigate(profilePage)} onWritten={onFinished} />;
}

/** İlk açılışta geçen kişi hedeflerini sonradan buradan hesaplar. */
export function CalculateTargets() {
  const leave = () => navigate(PAGE.targets, { replace: true });
  return <TargetSetup onFinished={async () => leave()} skip={{ text: "Vazgeç", act: leave }} />;
}
