/** Sayfa oturum çerezi olmadan mı açıldı; sunucu yazar (server/http/site.ts). */
export const isSignedOut = () => document.querySelector('meta[name="signed-out"]') !== null;
