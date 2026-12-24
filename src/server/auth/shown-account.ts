/**
 * Sayfanın gösterdiği hesabı söyleyen başlık. Kişi başka sekmede hesap değiştirmiş olabilir; geri alınamayacak bir karar
 * (Claude'a izin, hesabı silme) yalnızca sayfada görünen hesap hâlâ oturumdaysa uygulanır.
 */
export const shownAccount = (email: string) => ({ "x-shown-account": encodeURIComponent(email) });

export const isShown = (headers: Headers, email: string) =>
  Object.entries(shownAccount(email)).every(([name, value]) => headers.get(name) === value);
