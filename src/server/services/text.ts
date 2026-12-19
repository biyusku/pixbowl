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

/** Türkçede ünlüyle başlayan ek alınca son ünsüz yumuşar: çekirdek → çekirdeği, yoğurt → yoğurdu. */
const SOFTENED: Record<string, string> = { k: "g", p: "b", t: "d" };

/**
 * Aranan her sözcük metnin içinde geçiyor mu? Sözcüğün parçası da yeter.
 * İkisi de `normalizeText`'ten geçmiş olmalı.
 */
export function matchesWords(query: string, text: string): boolean {
  return query.split(" ").every((word) => {
    const softened = SOFTENED[word.slice(-1)];
    return text.includes(word) || (softened !== undefined && word.length > 2 && text.includes(word.slice(0, -1) + softened));
  });
}
