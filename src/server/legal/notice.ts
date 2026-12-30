/*
 * ŞABLON. `/privacy` sayfasının metni. Yayına çıkmadan önce kendi metnini yaz; bu depo hukuki metin vermez.
 * Metin değişince sürümü de değiştir: herkes sonraki gelişinde yeni metni görür ve rızasını yeniden verir.
 */

/** Metnin tarihi; aynı gün ikinci kez değişirse sonuna sıra eklenir ("2026-01-01.2"). */
export const NOTICE_VERSION = "2026-01-01";

/** Bir bölüm: düz cümleler, ya da başlığı ve açıklaması olan maddeler. */
export type NoticeSection = { title: string; intro?: string[]; items?: { name: string; text: string }[]; outro?: string[] };

/** Metinde veriyi işleyenin adının ve adresinin geleceği yerler; ikisi sunucunun ayarından gelir. */
export const CONTROLLER_MARK = "{işleyen}";
export const CONTACT_MARK = "{adres}";

export const NOTICE: NoticeSection[] = [
  {
    title: "Veriyi kim işliyor",
    intro: [`Şablon metin: Verinin sorumlusu ${CONTROLLER_MARK}. Sorular için ${CONTACT_MARK} adresine yazılır.`],
  },
  { title: "Neyi, neden saklıyoruz", items: [{ name: "Örnek madde", text: "Şablon metin: Hangi veri, ne için tutuluyor?" }] },
  { title: "Kime gidiyor", items: [{ name: "Örnek şirket", text: "Şablon metin: Veriyi gören her şirketi yaz: barındıran, bağlanan AI asistanları." }] },
  { title: "Ne kadar tutuyoruz", intro: ["Şablon metin: Verinin ne zaman silindiğini yaz."] },
  { title: "Hakların", intro: ["Şablon metin: Kişinin haklarını ve nasıl başvuracağını yaz."] },
];
