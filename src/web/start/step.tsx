import type { ComponentProps, ReactNode } from "react";
import { PreviousIcon } from "../icons.tsx";
import { IconButton, PageHeader, primaryClass, titleClass } from "../ui.tsx";

/**
 * İlk açılışın bir sayfası: tek iş, sayfanın sonunda tek ana düğme. Gezinme çubuğu ve "adım 2/4" gibi sayaç yoktur.
 * `actions` ekranın altına iner; içerik uzunsa onun ardından gelir.
 */
export function StepPage({ title, lead, onBack, children, actions }: { title: string; lead?: string; onBack?: () => void; children: ReactNode; actions: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pt-[max(0.625rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      {onBack ? (
        <header className="mb-2.5 flex min-h-13 items-center">
          <span className="-mr-2 -ml-2.5">
            <IconButton label="Geri" onClick={onBack}>
              <PreviousIcon />
            </IconButton>
          </span>
          <h1 className={titleClass}>{title}</h1>
        </header>
      ) : (
        <PageHeader title={title} />
      )}
      {lead && (
        <div className="mt-1 mb-[18px]">
          <p className="px-1">{lead}</p>
        </div>
      )}
      {children}
      <div className="mt-auto flex flex-col gap-2 pt-[18px]">{actions}</div>
    </main>
  );
}

/** Sayfanın ana düğmesi; henüz basılamıyorsa rengi çekilir, yazısı okunur kalır. */
export const StepButton = (props: ComponentProps<"button">) => (
  <button type="submit" {...props} className={`${primaryClass} w-full disabled:bg-off disabled:text-muted`} />
);

/** Ana düğmenin altındaki sessiz seçenek. */
export const QuietButton = (props: ComponentProps<"button">) => (
  <button type="button" {...props} className="min-h-12 w-full rounded-control px-4 text-center font-bold" />
);
