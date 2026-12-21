import { type ReactNode, useEffect, useRef, useState } from "react";
import { ChevronRightIcon } from "./icons.tsx";
import { AtLeast } from "./status.tsx";
import { cardClass, noteClass, SectionHeading } from "./ui.tsx";

type Props = {
  /** Açıkken başlık "Tüm besinler"dir; kapalıyken bu. */
  heading: string;
  /** Kapalı satırın sağında gizli kalanlar. */
  more: string | null;
  /** Kartın iç boşluğu. */
  padding?: string;
  children: (open: boolean) => ReactNode;
  /** Kartın altı: lejant ve notlar. */
  below: (open: boolean) => ReactNode;
};

/**
 * Besinler, tek yerde. Kapalıyken yalnızca dikkat isteyenler; "Tüm besinler" aynı kartta hepsini açar, başlık da
 * onunla değişir. Açınca ve kapatınca odak başlığa gider: basılan satır yerinden kalkar, kullanıcı listenin
 * başında kalır.
 */
export function NutrientList({ heading: closedHeading, more, padding = "px-4 py-1", children, below }: Props) {
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const toggled = useRef(false);

  useEffect(() => {
    if (!toggled.current) return;
    toggled.current = false;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  const content = children(open);
  return (
    <section aria-labelledby="besinler" className="flex flex-col">
      <SectionHeading id="besinler" ref={heading}>
        {open ? "Tüm besinler" : closedHeading}
      </SectionHeading>
      <div id="besin-listesi" className={`${cardClass} mt-[11px] ${padding}`}>
        {content}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="besin-listesi"
          onClick={() => {
            toggled.current = true;
            setOpen(!open);
          }}
          className={`flex min-h-12 w-full items-center justify-between gap-2 text-left font-semibold ${content ? "border-t border-line" : ""}`}
        >
          {open ? "Daha az göster" : "Tüm besinler"}
          {!open && (
            <span className="flex items-center gap-2 text-sm font-medium text-muted">
              {more}
              <ChevronRightIcon />
            </span>
          )}
        </button>
      </div>
      {below(open)}
    </section>
  );
}

/** ≥ işaretinin anlamı; sayfada işaret varken bir kez yazar. */
export function AtLeastNote() {
  return (
    <p className={noteClass}>
      <AtLeast spoken={false} />
      <span className="sr-only">"En az" </span>
      işaretli değerin bazı kayıtlarda verisi yok, gerçeği daha yüksek olabilir.
    </p>
  );
}
