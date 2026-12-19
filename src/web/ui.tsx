import type { ComponentProps, ReactNode } from "react";

/** Kabuğun dışındaki tek işlik sayfalar: giriş, kurulum, onay, hata. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
      <h1 className={titleClass}>{title}</h1>
      {children}
    </main>
  );
}

export const titleClass = "text-3xl font-extrabold tracking-tight text-balance";

const focusClass = "outline-offset-2 focus-visible:outline-2 focus-visible:outline-link";

export function Button({ secondary, className = "w-full", ...props }: ComponentProps<"button"> & { secondary?: boolean }) {
  const colors = secondary ? "border border-line bg-card hover:bg-track" : "bg-leaf text-on-leaf hover:bg-leaf-press";
  return (
    <button
      type="button"
      {...props}
      className={`min-h-12 rounded-xl px-4 font-semibold disabled:opacity-50 ${focusClass} ${colors} ${className}`}
    />
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-over-track px-4 py-3 text-over-ink">
      {children}
    </p>
  );
}

/** Bir değeri ya da kısa listeyi sayfadan ayıran yüzey. */
export const cardClass = "rounded-2xl border border-line bg-card";
export const linkClass = `font-semibold text-link underline underline-offset-4 ${focusClass}`;
export const inputClass = `min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base font-normal ${focusClass}`;
