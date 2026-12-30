/*
 * ŞABLON. İlk açılışta kişinin işaretlediği iki beyan. Yayına çıkmadan önce kendi cümlelerini yaz; bu depo hukuki metin
 * vermez. Cümle değişince sürümü de değiştir: herkese yeniden sorulur.
 */
export const CONSENT_VERSION = "2026-01-01";

export const DECLARATIONS = {
  /** Hedefler yetişkin içindir. */
  adult: "Şablon metin: 18 yaşında ya da daha büyüğüm.",
  health_data: "Şablon metin: Sağlık verimin işlenmesine izin veriyorum.",
} as const;
