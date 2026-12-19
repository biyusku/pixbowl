import type { ComponentProps, ReactNode } from "react";

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {children}
    </main>
  );
}

export function Button({ secondary, ...props }: ComponentProps<"button"> & { secondary?: boolean }) {
  const colors = secondary
    ? "border border-stone-300 hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-900"
    : "bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700";
  return (
    <button
      type="button"
      {...props}
      className={`min-h-12 w-full rounded-xl px-4 text-base font-medium outline-offset-2 focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50 ${colors}`}
    />
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
      {children}
    </p>
  );
}

export const linkClass = "font-medium text-emerald-700 underline underline-offset-4 dark:text-emerald-400";
