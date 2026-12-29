import { useCallback } from "react";
import { isWater } from "../../server/services/water-nutrient.ts";
import { getMeta, getSeries, getWeekSummary, type Meta, type NutrientSummary, type Series, type Summary } from "../api.ts";
import { useLoaded } from "../use-loaded.ts";

export type Week = { meta: Meta; summary: Summary; series: Series };

/** Haftanın özeti ve günleri. Adreste gün yoksa "bu hafta"nın hangisi olduğunu sunucu söyler, tarayıcının saati değil. */
async function loadWeek(wanted: string | null): Promise<Week> {
  const [meta, summary] = await Promise.all([getMeta(), getWeekSummary(wanted)]);
  return { meta, summary, series: await getSeries(summary.date_from, summary.date_to) };
}

export const useWeek = (wanted: string | null) => useLoaded(useCallback(() => loadWeek(wanted), [wanted]));

/**
 * Bir besinin haftası: pazartesiden pazara her gün, o günün kayıt sayısı ve değeriyle. `logged`: o gün bu besin için bir
 * şey yazılmış mı. Suyun günü yemek kaydının değil suyun yazıldığı gündür; içilmemiş gün "verisi yok" sayılmaz.
 */
export function daysOf(nutrient: Pick<NutrientSummary, "key">, { nutrients, days }: Series) {
  const index = nutrients.findIndex(({ key }) => key === nutrient.key);
  return days.map(({ date, entry_count, values }) => {
    const value = values[index]!;
    return { date, entry_count, logged: isWater(nutrient) ? value.total !== null : entry_count > 0, value };
  });
}
export type WeekDay = ReturnType<typeof daysOf>[number];

/** Suyun yazıldığı günler. */
export const waterDays = ({ series }: Pick<Week, "series">) => {
  const water = series.nutrients.find(isWater);
  return water ? daysOf(water, series).filter(({ logged }) => logged) : [];
};

/**
 * Hafta içinde hedef değişti mi: kaydı olan bir gün, haftanın karşılaştırıldığı hedeften (son kayıtlı günün hedefi)
 * başka bir hedefle değerlendirilmiş. Aynı değerin yeniden yazılması değişiklik değildir.
 */
export const targetChanged = ({ target }: Pick<NutrientSummary, "target">, days: WeekDay[]) =>
  days.some(({ logged, value }) => logged && (value.target?.amount !== target?.amount || value.target?.type !== target?.type));

/** Günler ile ortalamanın neden farklı hedefe baktığı; yalnızca hafta içinde hedef değiştiyse yazılır. */
export const changedText = ({ target }: Pick<NutrientSummary, "target">) =>
  target
    ? "Hedef hafta içinde değişti: her gün kendi hedefine, ortalama son hedefe göre."
    : "Hedef hafta içinde kaldırıldı: günler kendi hedefine göre, ortalamanın hedefi yok.";
