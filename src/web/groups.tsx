import type { ReactNode } from "react";
import type { Nutrient } from "./api.ts";
import { GROUPS } from "./labels.ts";

/** Kartın içinde gruplarıyla besin listesi. Boş grubun başlığı yazılmaz; satırları `children` çizer (`li`). */
export function Groups<Item extends Pick<Nutrient, "group">>({ items, children }: { items: Item[]; children: (item: Item) => ReactNode }) {
  return (Object.keys(GROUPS) as Nutrient["group"][]).map((group) => {
    const inGroup = items.filter((item) => item.group === group);
    if (inGroup.length === 0) return null;
    return (
      <section key={group} aria-labelledby={`grup-${group}`} className="not-first:border-t not-first:border-line">
        <h3 id={`grup-${group}`} className="pt-[18px] pb-1.5 text-[15px] type-strong">
          {GROUPS[group]}
        </h3>
        <ul className="divide-y divide-line">{inGroup.map(children)}</ul>
      </section>
    );
  });
}
