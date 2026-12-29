/**
 * Su, besin listesinde durur çünkü hedefi oradadır; miktarı ise yemek kayıtlarından değil kendi tablosundan gelir. Hangi
 * besinin su olduğu yalnızca burada yazar; site de buradan okur.
 */
const WATER = "water";

export const isWater = ({ key }: { key: string }) => key === WATER;

/** Kayda ve yiyeceğe yazılabilen, onların değeri olarak gösterilen besinler. */
export const withoutWater = <T extends { key: string }>(nutrients: readonly T[]): T[] => nutrients.filter((nutrient) => !isWater(nutrient));

/** Su ayrılmadan önce yazılmış değer satırda durur ama kaydın besini olarak gösterilmez ve yeni kayda taşınmaz. */
export function valuesWithoutWater<Value>(values: Record<string, Value>): Record<string, Value> {
  const { [WATER]: _water, ...others } = values;
  return others;
}
