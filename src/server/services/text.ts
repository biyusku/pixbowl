/**
 * Aramada büyük-küçük harf ve Türkçe karakter farkını kaldırır: "Çekirdeği" ve "cekirdegi" aynı olur.
 *
 * Harfler işaretlerinden ayrılıp işaretler atılır. "İ" küçülünce "i" ve ayrı bir nokta işareti olur,
 * o da böyle gider. "ı" ise işaretli bir "i" değil ayrı bir harftir, elle çevrilir.
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ı", "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
