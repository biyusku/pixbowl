/*
 * Kutuya yazılan miktarın sayıya çevrilmesi. Doğrulayan servistir; burada yalnızca yazımın ne demek
 * olduğu çözülür. Türkçede ondalık ayırıcı virgüldür, klavyede çoğu zaman noktadır: ikisi de kabul.
 */

/** "1.250" ve "12.500" gibi yazımlar: hem binlik ayırıcılı tam sayı hem noktalı ondalık olarak okunur. */
const AMBIGUOUS = /^[1-9]\d{0,2}\.\d{3}$/;

/**
 * "12,5" ve "12.5" aynı sayıdır. Boş kutu `undefined` olur, sıfır değil. Sayıya çevrilemeyen metin olduğu
 * gibi gider ve hatasını servis söyler. Belirsiz yazım buraya gelmeden `ambiguityOf` ile sorulur.
 */
export function parseAmount(text: string): number | undefined {
  const value = text.trim();
  if (value === "") return undefined;
  if (AMBIGUOUS.test(value) || !/^-?\d+([.,]\d+)?$/.test(value)) return value as unknown as number;
  return Number(value.replace(",", "."));
}

/** Küsuratı olmayan ölçü (ml): "1.250" burada iki türlü okunmaz, bin iki yüz ellidir. */
export const parseWhole = (text: string) => parseAmount(AMBIGUOUS.test(text.trim()) ? text.replace(".", "") : text);

/** Kutuya yazılacak sayı: ondalık virgüllü, basamak ayırıcısız; `parseAmount` aynı sayıyı geri okur. */
export const amountText = (value: number | null | undefined) => (value == null ? "" : String(value).replace(".", ","));

/**
 * "1.250" bin iki yüz elli de olabilir, bir virgül yirmi beş de. Yanlış tahmin edip sessizce yazmak yerine
 * iki okumayı da gösterip sorar. Belirsiz değilse `undefined`.
 */
export function ambiguityOf(text: string): string | undefined {
  const value = text.trim();
  if (!AMBIGUOUS.test(value)) return undefined;
  const whole = value.replace(".", "");
  const decimal = value.replace(".", ",");
  return `${value} iki türlü okunabilir: ${whole} ya da ${decimal}. Tam sayıysa noktasız (${whole}), ondalıksa virgülle (${decimal}) yaz.`;
}

/** Formdaki kutulardan belirsiz olanlar: alan adı ve sorusu. Boşsa form gönderilebilir. */
export function ambiguousFields(texts: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(texts).flatMap(([field, text]) => {
      const question = ambiguityOf(text);
      return question ? [[field, question]] : [];
    }),
  );
}
