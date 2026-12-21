import { useCallback } from "react";
import { getMeta, getSeries, getWeekSummary, type Meta, type NutrientSummary, type Series, type Summary } from "../api.ts";
import { useLoaded } from "../use-loaded.ts";

export type Week = { meta: Meta; summary: Summary; series: Series };

/** Haftanın özeti ve günleri. Adreste gün yoksa "bu hafta"nın hangisi olduğunu sunucu söyler, tarayıcının saati değil. */
async function loadWeek(wanted: string | null): Promise<Week> {
  const [meta, summary] = await Promise.all([getMeta(), getWeekSummary(wanted)]);
  return { meta, summary, series: await getSeries(summary.date_from, summary.date_to) };
}

export const useWeek = (wanted: string | null) => useLoaded(useCallback(() => loadWeek(wanted), [wanted]));

/** Bir besinin haftası: pazartesiden pazara her gün, o günün kayıt sayısı ve değeriyle. */
export function daysOf({ key }: Pick<NutrientSummary, "key">, { nutrients, days }: Series) {
  const index = nutrients.findIndex((nutrient) => nutrient.key === key);
  return days.map(({ date, entry_count, values }) => ({ date, entry_count, value: values[index]! }));
}
export type WeekDay = ReturnType<typeof daysOf>[number];

/**
 * Hafta içinde hedef değişti mi: kaydı olan bir gün, haftanın karşılaştırıldığı hedeften (son kayıtlı günün hedefi)
 * başka bir hedefle değerlendirilmiş. Aynı değerin yeniden yazılması değişiklik değildir.
 */
export const targetChanged = ({ target }: Pick<NutrientSummary, "target">, days: WeekDay[]) =>
  days.some(({ entry_count, value }) => entry_count > 0 && (value.target?.amount !== target?.amount || value.target?.type !== target?.type));

/** Günler ile ortalamanın neden farklı hedefe baktığı; yalnızca hafta içinde hedef değiştiyse yazılır. */
export const changedText = ({ target }: Pick<NutrientSummary, "target">) =>
  target
    ? "Hedef hafta içinde değişti: her gün kendi hedefine, ortalama son hedefe göre."
    : "Hedef hafta içinde kaldırıldı: günler kendi hedefine göre, ortalamanın hedefi yok.";
