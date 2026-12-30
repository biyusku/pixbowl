import { useEffect, useRef } from "react";
import { StepButton } from "../start/step.tsx";
import { centeredClass, saidClass, welcomeClass, WelcomeScene, WelcomeText, welcomeTitleClass } from "../welcome.tsx";

/** Bağlanan kişiye ne yazacağını gösteren tek örnek. */
const FIRST_MESSAGE = "Kahvaltıda iki yumurta ve bir dilim ekmek yedim";

/** Bağlantı kurulunca adımların yerine gelen ekran. `name`: bağlananın, sunucunun söylediği adı. */
export function Connected({ name, onFinished, busy }: { name: string; onFinished: () => void; busy?: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  // Kişinin durduğu düğme adımlarla birlikte gitti: odak başlığa geçer, ekran okuyucu da değişimi buradan duyar.
  useEffect(() => title.current?.focus(), []);
  return (
    <main className={`${welcomeClass} ${centeredClass}`}>
      <WelcomeScene />
      <WelcomeText>
        <h1 ref={title} tabIndex={-1} className={`${welcomeTitleClass} outline-none`}>
          {name} bağlandı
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
