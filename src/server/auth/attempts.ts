import { createLimiter, LIMITS } from "../http/limits.ts";

/**
 * Yanlış parola denemeleri. Dar sayaç bir ağın bir hesaba yaptığı denemeleri, geniş olan bütün ağların o hesaba
 * yaptıklarını sayar: ilki sahibinden başkasını etkilemez, ikincisi adres değiştiren saldırganı durdurur. Giriş, parola
 * değiştirme ve hesap silme aynı sayaçtadır. Sayılar ve gerekçeleri docs/durum.md'de.
 */
export function createAttempts() {
  const narrow = createLimiter(LIMITS.password);
  const wide = createLimiter(LIMITS.passwordAnywhere);
  const keyOf = (email: string, network: string) => `${network} ${email}`;
  return {
    /**
     * Denemeyi, parolaya bakılmadan önce sayar: aynı anda gelen istekler sınırı aşamasın.
     *
     * @returns Sınır aşıldıysa kaç saniye bekleneceği, aşılmadıysa 0.
     */
    count(email: string, network: string): number {
      // Kendi sınırını aşmış ağ, geniş sayacı doldurup hesabın sahibini kilitleyemez.
      return narrow(keyOf(email, network)) || wide(email);
    },
    /** Parola doğruydu ya da yenisi kondu. */
    clear(email: string, network: string): void {
      narrow.clear(keyOf(email, network));
      wide.clear(email);
    },
  };
}
export type Attempts = ReturnType<typeof createAttempts>;
