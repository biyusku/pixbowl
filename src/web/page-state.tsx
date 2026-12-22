import type { ReactNode } from "react";
import type { ApiError, Meta } from "./api.ts";
import { ErrorMessage } from "./form.tsx";
import { type Back, Button, cardClass, PageHeader } from "./ui.tsx";

/** Sayfanın verisi gelmeden ya da gelmeyince ne göründüğü; bütün sayfalarda aynıdır. */

const Retry = ({ onRetry }: { onRetry: () => void }) => (
  <Button secondary className="" onClick={onRetry}>
    Yeniden dene
  </Button>
);

/** Sayfa daha önce açılmıştı, tazelenemedi: eldeki veri görünür kalır, eski olabileceği söylenir. */
export function StaleNotice({ error, nutrients, onRetry }: { error: ApiError; nutrients?: Meta["nutrients"]; onRetry: () => void }) {
  return (
    <div role="alert" className={`${cardClass} flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-[18px] py-4`}>
      <p className="min-w-0 flex-1 basis-56">
        Tazelenemedi, görünen veri eski olabilir. <ErrorMessage error={error} nutrients={nutrients} reading />
      </p>
      <Retry onRetry={onRetry} />
    </div>
  );
}

type FailedProps = {
  title: string;
  error: ApiError;
  onRetry: () => void;
  /** Hatadan önce söylenecek: "Adresteki gün: 2026-02-30. " */
  lead?: string | false;
  back?: Back;
  /** Yeniden denemenin yanındaki çıkış yolu. */
  children?: ReactNode;
};

/** Sayfa hiç açılamadı: adres geçersiz ya da sunucuya ulaşılamıyor. */
export function Failed({ title, error, onRetry, lead, back, children }: FailedProps) {
  return (
    <div role="alert" className="flex flex-col gap-2.5">
      <PageHeader title={title} back={back} />
      <div className={`${cardClass} flex flex-col items-start gap-4 px-[18px] py-5`}>
        <p>
          {lead}
          <ErrorMessage error={error} reading />
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Retry onRetry={onRetry} />
          {children}
        </div>
      </div>
    </div>
  );
}

/** Yükleniyor: sayfanın iskeleti, aynı yerlerde aynı biçimler. `header` false ise başlık zaten yazılıdır. Kendiliğinden oynayan hareket yoktur. */
export function Loading({ header = true }: { header?: boolean }) {
  return (
    <div aria-busy="true">
      <p className="sr-only" role="status">
        Yükleniyor
      </p>
      {header && (
        <div aria-hidden className="flex min-h-13 flex-col justify-center gap-2 pl-1">
          <div className="h-6 w-28 rounded-control bg-track" />
          <div className="h-3 w-36 rounded-full bg-track" />
        </div>
      )}
      <div aria-hidden className="mt-2.5 h-[200px] rounded-scene bg-track" />
      <div aria-hidden className="mt-7 h-44 rounded-card bg-track" />
    </div>
  );
}
