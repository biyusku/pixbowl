/** Claude'u bağlayan kişi giriş ve kayıt sayfalarına, adresinde isteğin imzalı sorgusuyla gelir. */
export const isFromClaude = () => new URLSearchParams(location.search).has("sig");
/** Sunucuya gidecek hali; Claude'dan gelinmediyse yok. */
export const claudeRequest = () => (isFromClaude() ? location.search.slice(1) : undefined);
