import type { Entry, Nutrient, Summary } from "../api.ts";
import { formatAmount, formatNumber, formatTime } from "../format.ts";
import { MEALS } from "../labels.ts";
import { cardClass, SectionHeading } from "../ui.tsx";
import { AtLeast } from "./nutrients.tsx";

/** "80 g kabuğuyla, yenen 56 g, 2 küçük paket". Miktarı yazılmamış kayıtta boş. */
function quantityText({ grams, grams_basis, edible_grams, quantity_text }: Entry): string {
  const weight = grams === null ? null : formatAmount(grams, "g");
  const shelled = grams_basis === "with_shell" && edible_grams !== null;
  return [shelled ? `${weight} kabuğuyla, yenen ${formatAmount(edible_grams, "g")}` : weight, quantity_text]
    .filter((part) => part !== null)
    .join(", ");
}

type Props = {
  entries: Entry[];
  /** Öğün toplamları; sunucunun özetinden. Site toplama yapmaz. */
  meals: Summary["meals"];
  /** Bölüm etiketi: kayıt ve öğün sayısı, sunucunun özetinden. */
  label: string;
  /** Kayıtta gösterilecek besin. */
  lead: Nutrient;
  timeZone: string;
  onOpen: (entry: Entry) => void;
};

/**
 * Ne yedin: her öğün bir açık kart; başında öğün adı etiket rolüyle, sağında öğünün kalorisi. Satırda yiyecek
 * adı, altında etiketle miktar, saat ve tahminse "tahmin"; sağda kalori. Satıra dokununca düzeltme açılır.
 * Öğün içindeki sıra sunucunundur: yenme saati, saati bilinmeyen sonda.
 */
export function EntryList({ entries, meals, label, lead, timeZone, onOpen }: Props) {
  return (
    <section aria-labelledby="kayitlar" className="flex flex-col gap-3.5">
      <SectionHeading id="kayitlar" label={label}>
        Ne yedin
      </SectionHeading>
      {(Object.keys(MEALS) as Entry["meal"][]).map((meal) => {
        const list = entries.filter((entry) => entry.meal === meal);
        if (list.length === 0) return null;
        const total = meals.find((summary) => summary.meal === meal);
        return (
          <section key={meal} aria-labelledby={`ogun-${meal}`} className={cardClass}>
            <div className="flex items-baseline justify-between gap-3 px-[18px] pt-4 pb-3">
              <h3 id={`ogun-${meal}`} className="type-label text-ember-text">
                {MEALS[meal]}
              </h3>
              {total && <MealEnergy total={total} unit={lead.unit} />}
            </div>
            <ul>
              {list.map((entry) => (
                <li key={entry.id} aria-label={entry.name} className="border-t border-line">
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="grid min-h-12 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-[18px] py-3 text-left -outline-offset-2"
                  >
                    <EntryText entry={entry} lead={lead} timeZone={timeZone} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

/** Öğünün kalorisi sunucudan gelir; bazı kayıtlarında kalori bilinmiyorsa ≥ ile yazılır. */
function MealEnergy({ total, unit }: { total: Summary["meals"][number]; unit: string }) {
  if (total.energy === null) return <span className="text-sm text-muted">veri yok</span>;
  return (
    <span className="type-display text-[17px] whitespace-nowrap tabular-nums">
      {total.energy_entries_with_data < total.entry_count && <AtLeast />}
      {formatAmount(total.energy, unit)}
    </span>
  );
}

function EntryText({ entry, lead, timeZone }: { entry: Entry; lead: Nutrient; timeZone: string }) {
  const energy = entry.nutrients[lead.key];
  const details = [
    quantityText(entry),
    entry.eaten_at && formatTime(entry.eaten_at, timeZone),
    entry.confidence === "low" && "tahmin",
  ].filter(Boolean);
  return (
    <>
      <span className="min-w-0 font-semibold break-words">{entry.name}</span>
      <span className="row-span-2 text-right whitespace-nowrap">
        {energy === undefined ? (
          <span className="text-sm text-muted">veri yok</span>
        ) : (
          <span className="text-[17px] leading-none font-extrabold tracking-tight tabular-nums [font-stretch:112%]">
            {formatNumber(energy)}
            <span className="sr-only"> {lead.unit}</span>
          </span>
        )}
      </span>
      {details.length > 0 && <span className="mt-1 type-label text-[10.5px] break-words text-muted">{details.join(" · ")}</span>}
    </>
  );
}
