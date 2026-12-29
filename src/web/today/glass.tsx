import { ROWS, TOP } from "./glass-rows.ts";

/** Piksel bardak: iki yanı aşağıda bir piksel daralır. Süstür, ne kadar içildiğini yanındaki yazı söyler. */
export function Glass({ filled }: { filled: number }) {
  const level = TOP + ROWS - filled;
  return (
    <svg viewBox="0 0 14 18" shapeRendering="crispEdges" aria-hidden data-filled={filled} className="h-[54px] w-[42px] shrink-0">
      {Array.from({ length: TOP + ROWS + 1 }, (_, y) => {
        const wall = y < 9 ? 1 : 2;
        const wet = y >= level && y < TOP + ROWS;
        return (
          <g key={y}>
            {wet && <rect x={wall + 1} y={y} width={12 - 2 * wall} height="1" className={y === level ? "fill-water-top" : "fill-water"} />}
            {wet && y > level + 1 && y < 14 && <rect x={wall + 2} y={y} width="1" height="1" className="fill-water-top" />}
            <rect x={wall} y={y} width="1" height="1" className="fill-glass" />
            <rect x={13 - wall} y={y} width="1" height="1" className="fill-glass" />
          </g>
        );
      })}
      <path d="M2 16h10v1H2zM3 17h8v1H3z" className="fill-glass" />
    </svg>
  );
}
