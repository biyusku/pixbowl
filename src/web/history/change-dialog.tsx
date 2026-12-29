import type { ReactNode } from "react";
import type { Change, Nutrient } from "../api.ts";
import { Dialog } from "../form.tsx";
import { Link } from "../router.tsx";
import { cardClass, noteClass } from "../ui.tsx";
import { fieldName, isLongText, titleOf, valueText, whoAndWhen } from "./texts.ts";

type Props = { change: Change; nutrients: Nutrient[]; today: string; onClose: () => void };

/**
 * Değişikliğin ayrıntısı: kim, ne zaman; düzeltmede yalnızca değişen alanlar önce ve sonra sütunlarıyla, öteki
 * işlemlerde değerler tek sütunla. Hiçbir şey buradan değiştirilmez.
 */
export function ChangeDialog({ change, nutrients, today, onClose }: Props) {
  const { entity, action, subject, changed, values } = change;
  const text = (field: string, value: Change["values"][number]["value"]) => valueText(field, value, { nutrients, today, unit: subject.unit });
  // Ad ve suyun miktarı pencerenin başlığındadır.
  const known = values.filter(({ field }) => field !== "name" && field !== "amount_ml");
  const hasNutrients = [...changed, ...values].some(({ field }) => field.startsWith("nutrients."));
  return (
    <Dialog title={titleOf(change)} onClose={onClose}>
      <p className="px-1 text-muted">{whoAndWhen(change, today)}</p>
      {action === "update" && changed.length === 0 && <p className="px-1">Görünen değerlerde fark yok.</p>}
      {(changed.length > 0 || known.length > 0) && (
        <div className={`${cardClass} px-4 py-1`}>
          <table className="w-full">
            {changed.length > 0 && (
              <thead>
                <tr className="h-9 border-b border-line text-[13.5px] text-muted">
                  <td />
                  <th scope="col" className="pl-3 text-right font-medium">
                    Önce
                  </th>
                  <th scope="col" className="pl-3 text-right font-medium">
                    Sonra
                  </th>
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-line">
              {changed.map(({ field, before, after }) =>
                isLongText(field) ? (
                  <LongRow key={field} name={fieldName(field, nutrients)}>
                    <p className="text-muted">Önce: {text(field, before)}</p>
                    <p className="font-semibold">Sonra: {text(field, after)}</p>
                  </LongRow>
                ) : (
                  <tr key={field} className="h-[42px]">
                    <FieldName>{fieldName(field, nutrients)}</FieldName>
                    <Value className="min-w-23 text-muted">{text(field, before)}</Value>
                    <Value className="type-strong min-w-23">{text(field, after)}</Value>
                  </tr>
                ),
              )}
              {known.map(({ field, value }) =>
                isLongText(field) ? (
                  <LongRow key={field} name={fieldName(field, nutrients)}>
                    <p>{text(field, value)}</p>
                  </LongRow>
                ) : (
                  <tr key={field} className="h-[42px]">
                    <FieldName>{fieldName(field, nutrients)}</FieldName>
                    <Value className="type-strong">{text(field, value)}</Value>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      {entity === "food" && hasNutrients && <p className={noteClass}>Besin değerleri 100 gram içindir.</p>}
      {(entity === "entry" || entity === "water") && subject.day !== null && (
        <Link
          href={subject.day === today ? "/" : `/?gun=${subject.day}`}
          className="mx-auto inline-flex min-h-12 items-center rounded-control px-4 font-bold text-ember-text"
        >
          Kaydın gününü aç
        </Link>
      )}
    </Dialog>
  );
}

const FieldName = ({ children }: { children: string }) => (
  <th scope="row" className="py-1.5 text-left leading-tight font-semibold">
    {children}
  </th>
);

/** Sayı birimiyle aynı satırda kalır; beş haneli ve küsuratlı miktar 360 px'te de sığsın diye biraz küçülür. */
function Value({ className, children }: { className: string; children: string }) {
  const fit = /^\d/.test(children) ? `whitespace-nowrap ${children.length > 10 ? "text-sm" : ""}` : "";
  return <td className={`py-1.5 pl-3 text-right leading-tight tabular-nums ${fit} ${className}`}>{children}</td>;
}

/** Uzun metin dar sütuna girmez: adının altında, kartın bütün genişliğinde yazar. */
function LongRow({ name, children }: { name: string; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={3} className="py-2.5">
        <p className="leading-tight font-semibold">{name}</p>
        <div className="mt-1 flex flex-col gap-1 text-[15px] leading-snug [overflow-wrap:anywhere]">{children}</div>
      </td>
    </tr>
  );
}
