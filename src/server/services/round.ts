/**
 * Yuvarlamanın tek yeri. Veritabanında ve ara hesaplarda tam hassasiyet kalır; yalnızca servisin
 * döndürdüğü değer yuvarlanır. Besinin kaç ondalıkla gösterileceği besin tablosundadır (`decimals`).
 *
 * İki hassasiyet vardır: toplamlar, ortalamalar ve listeler gösterim hassasiyetiyle (`nutrientRounder`),
 * tek bir kaydın kendi değerleri ondan iki hane ince (`preciseRounder`).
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

/** Tek kaydın değeri: yazılan 2,3 g lif 2,3 kalır, 7,199999 gibi ikili sayı artıkları görünmez. */
export const preciseRounder = (nutrients: readonly { key: string; decimals: number }[]) =>
  nutrientRounder(nutrients.map(({ key, decimals }) => ({ key, decimals: decimals + 2 })));
