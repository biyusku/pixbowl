import { PAGE } from "./pages.ts";

/*
 * Bırakılan adresler. Yer imleri, ana ekrana eklenmiş uygulamalar ve yarıda kalan bağlama istekleri bunlarla gelir.
 * Tarayıcı kalıcı yönlendirmeyi saklar: buradaki bir ad başka bir işe yeniden kullanılmaz, satır silinmez.
 */

const MOVED = new Map<string, string>([
  ["/hafta", PAGE.week],
  ["/hedefler", PAGE.targets],
  ["/hesap", PAGE.account],
  ["/gecmis", PAGE.history],
  ["/giris", PAGE.signIn],
  ["/kayit", PAGE.signUp],
  ["/parola", PAGE.newPassword],
  ["/basla", PAGE.start],
  ["/hesapla", PAGE.calculate],
  ["/bagla", PAGE.connect],
  ["/onay", PAGE.consent],
  ["/gizlilik", PAGE.privacy],
  ["/hata", PAGE.error],
  ["/paylasim.png", "/share.png"],
  ["/simge/32.png", "/icons/32.png"],
  ["/simge/180.png", "/icons/180.png"],
  ["/simge/192.png", "/icons/192.png"],
  ["/simge/512.png", "/icons/512.png"],
  ["/simge/maske-512.png", "/icons/maskable-512.png"],
]);

const RENAMED = new Map([
  ["gun", "day"],
  ["sekme", "tab"],
  ["silindi", "deleted"],
  ["profil", "profile"],
]);

/**
 * Sorgunun yalnızca eski adlarını çevirir. Gerisi çözülüp yeniden yazılmaz: giriş ve izin sayfalarının sorgusu
 * OAuth isteğinin kendisidir, imzasıyla birlikte harfi harfine taşınır.
 */
const renamed = (search: string) => search.replace(/(^\?|&)([^=&]+)/g, (whole, before: string, name: string) => (RENAMED.has(name) ? `${before}${RENAMED.get(name)}` : whole));

/** Eski adresin yenisi; eski değilse `undefined`. Yol hep buradaki listeden gelir, istekten yalnızca sorgu taşınır. */
export function newAddressOf(path: string, search: string): string | undefined {
  // Bugün eskiden kökteydi; kökün kendisi şimdi karşılamanındır.
  const page = path === "/" && /(?:^\?|&)gun=/.test(search) ? PAGE.today : MOVED.get(path);
  return page && `${page}${renamed(search)}`;
}
