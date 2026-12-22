/*
 * Açık duran sitenin yeni sürüme geçmesi. Ana ekrandaki uygulama günlerce kapanmayabilir; sunucu yenilenince
 * eldeki kod eski kalır. Sayfa kendi sürümünü bilir (sunucu yazar), her API yanıtı da sunucudakini söyler.
 * Farklıysa bir sonraki sayfa geçişi tam yüklemedir (router.tsx). Kullanıcıya bir şey sorulmaz ve gösterilmez.
 */

let served: string | null = null;

/** Sunucunun son söylediği sürüm. Derlenmiş site sunmuyorsa (geliştirme) hiç söylemez. */
export const servedVersion = () => served;

export function noteServedVersion({ headers }: Response) {
  served = headers.get("site-version") ?? served;
}
