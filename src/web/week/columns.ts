import type { DayValue, NutrientSummary } from "../api.ts";

/*
 * Haftanın gün sütunlarının geometrisi. Yüzde ve durum sunucudan gelir; burada yalnızca sütunun alanda nereye
 * kadar çıktığı hesaplanır. Hedef varken ölçek hedefin yüzdesidir; her gün kendi gününün hedefiyle çizilir.
 */

/** Alanın tepesi, hedefin yüzdesi olarak: olağan haftada tamam aralığının (%110) üstünde biraz boşluk kalır. */
const TOP = 117;
/** Hedefin beş katı yenen gün ölçeği büyütüp öteki altısını okunmaz yapmasın: tepe buradan öteye geçmez, sütunun ucu sivrilir. */
const HIGHEST_TOP = 160;

export type Columns = {
  /** Alanın yüzdesi olarak yükseklik; o gün kalorinin verisi yoksa null. */
  bars: { height: number | null; overflow: boolean }[];
  /** `around` hedefte tamam sayılan aralık. */
  band: { from: number; to: number } | null;
  /** Öteki hedef türlerinde hedefin çizgisi. */
  line: number | null;
};

export function columnsOf(days: Pick<DayValue, "total" | "target_percent">[], week: Pick<NutrientSummary, "target" | "met_range">): Columns {
  const { target, met_range } = week;
  // Hedefi olmayan gün, haftanın hedefine göre yerleşir ki yanındaki sütunlarla boyu karşılaştırılabilsin.
  const levels = days.map(({ total, target_percent }) => (total === null || !target ? total : (target_percent ?? (total / target.amount) * 100)));
  const highest = Math.max(0, ...levels.filter((level) => level !== null));
  const top = target ? Math.min(HIGHEST_TOP, Math.max(TOP, highest)) : highest || 1;
  const at = (level: number) => Math.min(100, (level / top) * 100);
  return {
    bars: levels.map((level) => ({ height: level === null ? null : at(level), overflow: level !== null && level > top })),
    band: target && met_range && { from: at(met_range.from), to: at(met_range.to) },
    line: target && !met_range ? at(100) : null,
  };
}
