import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Kurulum anahtarı bu başlıkta taşınır. Better Auth'un `context` alanı kullanılmadı, çünkü kayıt
 * seçenekleri GET ile isteniyor ve anahtar URL'ye, oradan da sunucu günlüklerine düşerdi.
 */
export const SETUP_TOKEN_HEADER = "x-setup-token";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** SETUP_TOKEN tanımlı değilse her değer reddedilir. */
export function isSetupAllowed(setupToken: string | undefined, headers: Headers | undefined): boolean {
  const given = headers?.get(SETUP_TOKEN_HEADER);
  if (!setupToken || !given) return false;
  return timingSafeEqual(digest(given), digest(setupToken));
}
