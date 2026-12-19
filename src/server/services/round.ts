/**
 * Yuvarlamanın tek yeri. Veritabanında ve ara hesaplarda tam hassasiyet kalır; yalnızca servisin
 * döndürdüğü değer yuvarlanır.
 */
const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  // toPrecision, 1.005 * 100 = 100.49999999999999 gibi ikili sayı artıklarını temizler.
  return Math.round(Number((value * factor).toPrecision(12))) / factor;
};

/** Besin miktarı ve gram. B12 gibi küçük birimler için iki hane gerekir. */
export const roundAmount = (value: number) => round(value, 2);
export const roundPercent = (value: number) => round(value, 1);
/** Önerilen hedef: kcal ve gramda küsurat anlamsız bir kesinlik izlenimi verir. */
export const roundSuggestion = (value: number) => round(value, 0);
