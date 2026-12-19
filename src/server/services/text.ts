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
const HARDENED: Record<string, string> = { g: "k", b: "p", d: "t" };

/** Bir yiyeceği söylerken adına gelen ekler, `normalizeText`'ten geçmiş haliyle. */
const SUFFIXES = [
  // yoğurdu, ekmeğini, çorbası, pirince
  ...["i", "u", "e", "a", "in", "un", "ini", "unu", "si", "su", "sini", "sunu", "yi", "yu", "ye", "ya"],
  // ekmekten, yoğurttan, peynirden, çorbadan
  ...["den", "dan", "ten", "tan"],
  // yoğurdundan, ekmeğinden, çorbasından
  ...["inden", "indan", "unden", "undan", "sinden", "sindan", "sunden", "sundan"],
  // Kütüphanedeki ad zaten iyelik ekliyse: çekirdeği → çekirdeğini, çekirdeğine, çekirdeğinden
  ...["ni", "nu", "ne", "na", "nin", "nun", "nden", "ndan"],
];

/** Sözcüğün ek almadan önceki olası halleri: yoğurdu → yoğurd, yoğurt. Çok kısa kök rastgele eşleşir, alınmaz. */
function stems(word: string): string[] {
  return SUFFIXES.filter((suffix) => word.endsWith(suffix) && word.length - suffix.length >= 3).flatMap((suffix) => {
    const stem = word.slice(0, -suffix.length);
    const hardened = HARDENED[stem.slice(-1)];
    return hardened === undefined ? [stem] : [stem, stem.slice(0, -1) + hardened];
  });
}

/**
 * Aranan her sözcük metnin içinde geçiyor mu? Sözcüğün parçası da yeter. Ekin yalnızca aranan sözcükte
 * ("yoğurdu") ya da yalnızca metinde ("çekirdeği") olması eşleşmeyi bozmaz; ama eki atılan kök metinde
 * tam sözcük olarak aranır ki "tahmin" olmasın.
 * İkisi de `normalizeText`'ten geçmiş olmalı.
 */
export function matchesWords(query: string, text: string): boolean {
  const textWords = new Set(text.split(" "));
  return query.split(" ").every((word) => {
    const softened = SOFTENED[word.slice(-1)];
    return (
      text.includes(word) ||
      (softened !== undefined && word.length > 2 && text.includes(word.slice(0, -1) + softened)) ||
      stems(word).some((stem) => textWords.has(stem))
    );
  });
}
