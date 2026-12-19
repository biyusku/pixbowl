import { useEffect, useState } from "react";
import type { Nutrient } from "../api.ts";
import { AmountField } from "../form.tsx";
import { GROUPS, leadOf } from "../labels.ts";

type Props = {
  nutrients: Nutrient[];
  /** Kutulardaki metinler, besin anahtarıyla. Olmayan ya da boş olan "bilinmiyor" demektir. */
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  errorAt: (field: string) => string | undefined;
};

export const nutrientFields = (nutrients: Nutrient[]) => nutrients.map(({ key }) => `nutrients.${key}`);

/** Serbest kaydın değerleri: kalori ve makrolar açık, ötekiler istenince açılır. */
export function NutrientFields({ nutrients, values, onChange, errorAt }: Props) {
  const lead = leadOf(nutrients);
  const isOpen = ({ group }: Nutrient) => group === lead?.group;
  const rest = nutrients.filter((nutrient) => !isOpen(nutrient));
  const hasError = rest.some(({ key }) => errorAt(`nutrients.${key}`));
  const [expanded, setExpanded] = useState(() => rest.some(({ key }) => values[key]));

  // Hatalı kutu kapalı bölümde gizli kalmasın.
  useEffect(() => {
    if (hasError) setExpanded(true);
  }, [hasError]);

  const fields = (list: Nutrient[]) => (
    <div className="grid grid-cols-2 gap-x-3 gap-y-4">
      {list.map(({ key, name, unit }) => (
        <AmountField
          key={key}
          label={name}
          unit={unit}
          value={values[key] ?? ""}
          onChange={(value) => onChange({ ...values, [key]: value })}
          error={errorAt(`nutrients.${key}`)}
        />
      ))}
    </div>
  );
  return (
    <>
      {fields(nutrients.filter(isOpen))}
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)} className="group rounded-xl border border-line">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 font-semibold -outline-offset-2 focus-visible:outline-2 focus-visible:outline-link">
          Öteki besinler
          <svg viewBox="0 0 12 12" aria-hidden className="size-3.5 fill-none stroke-current stroke-2 group-open:rotate-180">
            <path d="m2 4 4 4 4-4" />
          </svg>
        </summary>
        <div className="flex flex-col gap-5 px-4 pb-4">
          {(Object.keys(GROUPS) as Nutrient["group"][]).map((group) => {
            const list = rest.filter((nutrient) => nutrient.group === group);
            return (
              list.length > 0 && (
                <fieldset key={group}>
                  <legend className="mb-2 text-muted">{GROUPS[group]}</legend>
                  {fields(list)}
                </fieldset>
              )
            );
          })}
        </div>
      </details>
    </>
  );
}
