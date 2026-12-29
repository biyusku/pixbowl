import { useEffect, useState } from "react";
import type { Nutrient } from "../api.ts";
import { Field } from "../form.tsx";
import { ChevronDownIcon } from "../icons.tsx";
import { cardClass } from "../ui.tsx";
import { GROUPS, leadOf } from "../labels.ts";
import { withoutWater } from "../../server/services/water-nutrient.ts";

type Props = {
  nutrients: Nutrient[];
  /** Kutulardaki metinler, besin anahtarıyla. Olmayan ya da boş olan "bilinmiyor" demektir. */
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  errorAt: (field: string) => string | undefined;
};

export const nutrientFields = (nutrients: Nutrient[]) => withoutWater(nutrients).map(({ key }) => `nutrients.${key}`);

/** Serbest kaydın değerleri: kalori ve makrolar açık, ötekiler istenince açılır. Suyun kutusu yoktur, kendi kartından eklenir. */
export function NutrientFields({ nutrients: all, values, onChange, errorAt }: Props) {
  const nutrients = withoutWater(all);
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
        <Field
          key={key}
          inputMode="decimal"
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
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)} className={`group ${cardClass}`}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-card px-[18px] font-semibold -outline-offset-2 [&::-webkit-details-marker]:hidden">
          Öteki besinler
          <span className="transition-transform duration-200 group-open:rotate-180">
            <ChevronDownIcon />
          </span>
        </summary>
        <div className="flex flex-col gap-6 border-t-[1.5px] border-line px-[18px] pt-4 pb-5">
          {(Object.keys(GROUPS) as Nutrient["group"][]).map((group) => {
            const list = rest.filter((nutrient) => nutrient.group === group);
            return (
              list.length > 0 && (
                <fieldset key={group}>
                  <legend className="mb-3 text-[15px] type-strong">{GROUPS[group]}</legend>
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
