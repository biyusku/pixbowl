/**
 * Yuvarlamanın tek yeri. Veritabanında ve ara hesaplarda tam hassasiyet kalır; yalnızca servisin
 * döndürdüğü değer yuvarlanır. Besinin kaç ondalıkla gösterileceği besin tablosundadır (`decimals`).
 */
export const roundTo = (value: number, digits: number) => {
  const factor = 10 ** digits;
  // toPrecision, 1.005 * 100 = 100.49999999999999 gibi ikili sayı artıklarını temizler.
  return Math.round(Number((value * factor).toPrecision(12))) / factor;
};

/** Gram ve uyarı iletilerindeki ara değerler: besin olmayan, kullanıcının yazdığı ölçüler. */
export const roundAmount = (value: number) => roundTo(value, 2);
/** Yüzdeler tam sayıdır. */
export const roundPercent = (value: number) => roundTo(value, 0);
/** Önerilen hedef: kcal ve gramda küsurat anlamsız bir kesinlik izlenimi verir. */
export const roundSuggestion = (value: number) => roundTo(value, 0);

/** Besin anahtarından ondalık sayısına. Tabloda olmayan anahtar (olmamalı) iki haneyle yuvarlanır. */
export function nutrientRounder(nutrients: readonly { key: string; decimals: number }[]) {
  const digits = new Map(nutrients.map(({ key, decimals }) => [key, decimals]));
  return (key: string, value: number) => roundTo(value, digits.get(key) ?? 2);
}
