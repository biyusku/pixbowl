import { useEffect, useRef } from "react";
import { StepButton } from "../start/step.tsx";
import { centeredClass, saidClass, welcomeClass, WelcomeScene, WelcomeText, welcomeTitleClass } from "../welcome.tsx";
import { FIRST_MESSAGE } from "./claude.ts";

/** Bağlantı kurulunca adımların yerine gelen ekran. */
export function Connected({ onFinished, busy }: { onFinished: () => void; busy?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  // Kişinin durduğu düğme adımlarla birlikte gitti: odak başlığa geçer, ekran okuyucu da değişimi buradan duyar.
  useEffect(() => title.current?.focus(), []);
  return (
    <main className={`${welcomeClass} ${centeredClass}`}>
      <WelcomeScene />
      <WelcomeText>
        <h1 ref={title} tabIndex={-1} className={`${welcomeTitleClass} outline-none`}>
          Claude bağlandı
        </h1>
        <p className="mt-3 text-[17px]">Ne yediğini artık ona yazabilirsin. Örneğin:</p>
        <p className={`${saidClass} mt-3.5 w-fit`}>{FIRST_MESSAGE}</p>
        <div className="mt-[26px]">
          <StepButton type="button" onClick={onFinished} disabled={busy}>
            Bugüne geç
          </StepButton>
        </div>
      </WelcomeText>
    </main>
  );
}
