import { Mark, type Status } from "./status.tsx";

/** Hücrenin altı hali ve adları; sıra lejanttaki sıradır. */
const CELLS = { met: "tamam", neutral: "arada", low: "eksik", over: "aşıldı", nodata: "verisi yok", none: "kayıt yok" } as const;
export type CellState = keyof typeof CELLS;

/** Günün hali: kayıt yoksa ve besinin verisi yoksa durum yoktur, ikisi de "eksik" değildir. */
export function cellState(entry_count: number, { total, status }: { total: number | null; status: Status | null }): CellState {
  if (entry_count === 0) return "none";
  if (total === null) return "nodata";
  // Hedefi olmayan günün değeri vardır ama durumu yoktur.
  return status ?? "neutral";
}

const LOOKS: Record<CellState, string> = {
  met: "bg-met-fill",
  neutral: "border-[1.5px] border-rest bg-track",
  low: "bg-low-fill",
  over: "bg-over-fill",
  nodata: "border-[1.5px] border-dashed border-rest",
  none: "",
};

/** Isı haritasının hücresi. Altı hal biçimle de ayrılır; ekran okuyucuya adını satırın kendisi söyler. */
export function Cell({ state, small = false }: { state: CellState; small?: boolean }) {
  return (
    <span
      aria-hidden
      data-cell={state}
      className={`grid shrink-0 place-items-center justify-self-center ${small ? "size-4 rounded-[5px] [&_svg]:size-[9px]" : "size-5 rounded-[6px] max-[375px]:size-[18px]"} ${LOOKS[state]}`}
    >
      {(state === "low" || state === "over") && <Mark status={state} tone="cell" />}
      {state === "none" && <span className="size-1 rounded-full bg-rest" />}
    </span>
  );
}

/** Haritanın altındaki lejant: altı halin hepsi, adıyla. */
export function CellLegend() {
  return (
    <ul aria-label="Hücrelerin anlamı" className="flex flex-wrap gap-x-3.5 gap-y-1.5 px-1 text-[13.5px] text-muted">
      {(Object.keys(CELLS) as CellState[]).map((state) => (
        <li key={state} className="flex items-center gap-1.5">
          <Cell state={state} small />
          {CELLS[state]}
        </li>
      ))}
    </ul>
  );
}

export const cellName = (state: CellState) => CELLS[state];
