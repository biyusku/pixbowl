import type { Entry, Nutrient } from "../api.ts";
import { formatAmount, formatTime } from "../format.ts";
import { MEALS } from "../labels.ts";
import { cardClass, SectionHeading } from "../ui.tsx";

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
  /** Bölüm etiketi: kayıt ve öğün sayısı, sunucunun özetinden. */
  label: string;
  /** Kayıtta gösterilecek besin. */
  lead: Nutrient;
  timeZone: string;
  onOpen: (entry: Entry) => void;
};

/** Günün kayıtları, öğünlere göre. Öğün içindeki sıra sunucunundur: yenme saati, saati bilinmeyen sonda. */
export function EntryList({ entries, label, lead, timeZone, onOpen }: Props) {
  return (
    <section aria-labelledby="kayitlar" className="flex flex-col gap-3">
      <SectionHeading id="kayitlar" label={label}>
        Kayıtlar
      </SectionHeading>
      {(Object.keys(MEALS) as Entry["meal"][]).map((meal) => {
        const list = entries.filter((entry) => entry.meal === meal);
        if (list.length === 0) return null;
        return (
          <section key={meal} aria-labelledby={`ogun-${meal}`} className={cardClass}>
            <h3 id={`ogun-${meal}`} className="px-4 pt-3 font-bold">
              {MEALS[meal]}
            </h3>
            <ul className="divide-y divide-line">
              {list.map((entry) => (
                <li key={entry.id} aria-label={entry.name}>
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="flex w-full items-baseline justify-between gap-3 px-4 py-3 text-left -outline-offset-2 "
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

function EntryText({ entry, lead, timeZone }: { entry: Entry; lead: Nutrient; timeZone: string }) {
  const energy = entry.nutrients[lead.key];
  const details = [entry.eaten_at && formatTime(entry.eaten_at, timeZone), quantityText(entry)].filter(Boolean);
  return (
    <>
      <span className="min-w-0">
        <span className="block font-semibold break-words">{entry.name}</span>
        {details.length > 0 && <span className="block text-sm text-muted">{details.join(", ")}</span>}
      </span>
      <span className="shrink-0 text-right">
        {energy === undefined ? (
          <span className="block text-muted">veri yok</span>
        ) : (
          <span className="block font-semibold">{formatAmount(energy, lead.unit)}</span>
        )}
        {entry.confidence === "low" && (
          <span className="mt-0.5 inline-block rounded border border-dashed border-muted px-1 text-sm leading-snug text-muted">
            tahmin
          </span>
        )}
      </span>
    </>
  );
}
