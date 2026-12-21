/*
 * Çubuğun geometrisi. Sayı ve durum sunucudan gelir; burada yalnızca yüzdenin çubukta nereye düştüğü
 * hesaplanır. Ölçek sabittir: tamam aralığı ve sınır her gün aynı yerde durur, göz onu tanır.
 */

type TargetType = "min" | "max" | "around";

/** Çubuğun tamamı hedefin yüzde kaçıdır. `min` hedefte dolmak yeter; `max` ve `around` hedefte üstü de görünmeli. */
export const BAR_SCALE: Record<TargetType, number> = { min: 100, max: 120, around: 120 };

export type BarGeometry = {
  /** Dolgunun genişliği, çubuğun yüzdesi olarak; 0 ile 100 arası. */
  fill: number;
  /** Değer ölçeğin dışında kalıyor: çubuk dolu ve ucu sivri; kart taşmaz, gerçek yüzde yazıdadır. */
  overflow: boolean;
  /** `around` hedefte tamam sayılan aralık, çubuğun yüzdesi olarak. */
  band: { from: number; to: number } | null;
  /** Çizgiyle gösterilen hedef: `max` hedefte sınır, `around` hedefte yalnızca aralık aşılınca. Çubuğun yüzdesi olarak. */
  limit: number | null;
};

export function barGeometry(
  percent: number,
  type: TargetType,
  metRange: { from: number; to: number } | null,
): BarGeometry {
  const scale = BAR_SCALE[type];
  const at = (value: number) => Math.min(100, (Math.max(0, value) / scale) * 100);
  const passed = metRange !== null && percent > metRange.to;
  return {
    fill: at(percent),
    overflow: type !== "min" && percent > scale,
    band: metRange && { from: at(metRange.from), to: at(metRange.to) },
    limit: type === "max" || passed ? at(100) : null,
  };
}
