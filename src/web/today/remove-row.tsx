import type { ReactNode } from "react";
import { TrashIcon } from "../icons.tsx";

type Props = { hint: string; disabled: boolean; onRemove: () => void; children: ReactNode };

/** Pencerenin sonundaki silme düğmesi. Ana düğmeden çizgiyle ayrılır; geri alınabildiği için ayrıca sorulmaz. */
export function RemoveRow({ hint, disabled, onRemove, children }: Props) {
  return (
    <div className="-mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t-[1.5px] border-line px-5 pt-3">
      <p className="min-w-0 basis-24 grow text-sm text-muted">{hint}</p>
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        className="-mr-2 inline-flex min-h-12 items-center gap-2 rounded-control px-2 font-semibold text-over disabled:opacity-60"
      >
        <TrashIcon />
        {children}
      </button>
    </div>
  );
}
