import type { ReactNode } from "react";
import type { Entry, Nutrient, Summary } from "../api.ts";
import { formatAmount, formatNumber, percentOf } from "../format.ts";
import { MEALS } from "../labels.ts";
import { cardClass, noteClass, SectionHeading } from "../ui.tsx";
import { AtLeast } from "./nutrients.tsx";

type Props = {
  entries: Entry[];
  /** Günün özeti: öğün toplamları, kayıt sayısı ve tahmin payı buradan gelir. Site toplama yapmaz. */
  summary: Summary;
  /** Kayıtta gösterilecek besin. */
  lead: Nutrient;
  onOpen: (entry: Entry) => void;
};

/**
 * Ne yedin: bütün öğünler tek kartta. Öğünün başında adı ve kalorisi, altında tek satırlık kayıtlar: ad, miktar,
 * tahminse "tahmin", sağda kalori. Saat ve öteki ayrıntılar satıra dokununca açılan düzeltme penceresindedir.
 * Öğün içindeki sıra sunucunundur: yenme saati, saati bilinmeyen sonda.
 */
export function EntryList({ entries, summary, lead, onOpen }: Props) {
  const { percent: estimated } = summary.low_confidence_energy;
  return (
    <section aria-labelledby="kayitlar" className="flex flex-col">
      <SectionHeading id="kayitlar">Ne yedin</SectionHeading>
      <div className={`${cardClass} mt-[11px] px-4 py-1`}>
        {(Object.keys(MEALS) as Entry["meal"][]).map((meal) => {
          const list = entries.filter((entry) => entry.meal === meal);
          if (list.length === 0) return null;
          const total = summary.meals.find((item) => item.meal === meal);
          return (
            <section key={meal} aria-labelledby={`ogun-${meal}`} className="pt-3.5 pb-2 not-first:border-t not-first:border-line">
              <div className="flex items-baseline justify-between gap-3 pb-1 text-[15.5px]">
                <h3 id={`ogun-${meal}`} className="type-strong">
                  {MEALS[meal]}
                </h3>
                {total && <MealEnergy total={total} unit={lead.unit} />}
              </div>
              <ul>
                {list.map((entry) => (
                  <li key={entry.id} aria-label={entry.name}>
                    <button type="button" onClick={() => onOpen(entry)} className="flex min-h-12 w-full items-center gap-3 py-1.5 text-left leading-tight">
                      <EntryText entry={entry} lead={lead} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {entries.length < summary.entry_count && (
        <Note>
          {summary.entry_count} kaydın ilk {entries.length} tanesi gösteriliyor; toplamlar hepsini kapsar.
        </Note>
      )}
      {estimated !== null && estimated > 0 && <Note>Kalorinin {percentOf(estimated)} tahmin.</Note>}
    </section>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className={`mt-[9px] ${noteClass}`}>{children}</p>;

/** Kalorisi bilinmeyen kayıtta ve öğünde 0 değil, bilinmediği yazar. */
const Unknown = () => <span className="ml-auto text-sm whitespace-nowrap text-muted">bilinmiyor</span>;

/** Öğünün kalorisi sunucudan gelir; bazı kayıtlarında kalori bilinmiyorsa ≥ ile yazılır. */
function MealEnergy({ total, unit }: { total: Summary["meals"][number]; unit: string }) {
  if (total.energy === null) return <Unknown />;
  return (
    <span className="type-strong whitespace-nowrap tabular-nums">
      {total.energy_entries_with_data < total.entry_count && <AtLeast />}
      {formatAmount(total.energy, unit)}
    </span>
  );
}

function EntryText({ entry, lead }: { entry: Entry; lead: Nutrient }) {
  const energy = entry.nutrients[lead.key];
  // Gramı bilinen kayıtta gram, bilinmeyende yazıldığı gibi: "80 g", "1 tabak". İkisi birden düzeltme penceresindedir.
  const amount = entry.grams === null ? entry.quantity_text : formatAmount(entry.grams, "g");
  const details = [amount, entry.confidence === "low" && "tahmin"].filter(Boolean);
  return (
    <>
      <span className="min-w-0 break-words">
        <span className="font-medium">{entry.name}</span>
        {details.length > 0 && <span className="text-sm text-muted"> {details.join(", ")}</span>}
      </span>
      {energy === undefined ? (
        <Unknown />
      ) : (
        <span className="ml-auto font-semibold whitespace-nowrap tabular-nums">
          {formatNumber(energy)}
          <span className="sr-only"> {lead.unit}</span>
        </span>
      )}
    </>
  );
}
