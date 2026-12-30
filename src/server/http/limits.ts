import type { Context, MiddlewareHandler } from "hono";
import { PAGE } from "./pages.ts";

export type Limit = { max: number; seconds: number };

/**
 * İstek sınırları. Amaç kötü niyetli yükü ve kontrolden çıkmış bir istemciyi durdurmak; olağan kullanım bunların
 * yanına yaklaşmaz. Sayıların gerekçesi docs/durum.md'de.
 */
export const LIMITS = {
  /** Adres başına. Bir giriş 1, Claude'u bağlamak 3 istektir; mobil ağda çok kişi aynı adresi paylaşır. */
  signIn: { max: 60, seconds: 60 },
  /** Bir ağdan bir hesaba, yanlış parola. Doğru giriş sıfırlar. */
  password: { max: 10, seconds: 15 * 60 },
  /** Bir hesaba bütün ağlardan, yanlış parola. */
  passwordAnywhere: { max: 100, seconds: 60 * 60 },
  /** Adres başına, hesap açma isteği. Hem toplu hesap açmayı hem hangi e-postanın kayıtlı olduğunu tarayanı yavaşlatır. */
  signUp: { max: 30, seconds: 60 * 60 },
  /** Adres başına. Bütün kullanıcıların belirtecini claude.ai kendi birkaç adresinden yeniler: girişle aynı sınıra girmez. */
  auth: { max: 600, seconds: 60 },
  /** Kullanıcı başına. En kalabalık sayfa açılırken 5 istek atar. */
  api: { max: 300, seconds: 60 },
  /** Kullanıcı başına, araç çağrısı olarak; siteninkinden ayrı sayılır. Claude bir öğünü yazarken 5 ile 10 çağrı yapar. */
  mcp: { max: 300, seconds: 60 },
  /** Kullanıcı başına. Çok dolu bir hesabın dosyası sunucuyu 12 saniye çalıştırır; aynı anda kaç tane süreceği downloads.ts'te. */
  download: { max: 10, seconds: 60 * 60 },
} as const satisfies Record<string, Limit>;

/**
 * Anahtar başına sabit pencerede sayar. Sayaç süreçtedir: sunucu tek süreçtir, yeniden başlarsa sayım sıfırlanır.
 *
 * @returns Sınır aşıldıysa kaç saniye bekleneceği, aşılmadıysa 0. `count`: tek istekle gelen iş sayısı.
 */
export function createLimiter({ max, seconds }: Limit) {
  const windows = new Map<string, { count: number; until: number }>();
  let sweepAt = 0;
  const take = (key: string, count = 1): number => {
    const now = Date.now();
    // Süresi dolanlar atılmazsa her yeni anahtar bellekte kalır.
    if (now >= sweepAt) {
      for (const [old, { until }] of windows) if (until <= now) windows.delete(old);
      sweepAt = now + seconds * 1000;
    }
    let current = windows.get(key);
    if (!current || current.until <= now) windows.set(key, (current = { count: 0, until: now + seconds * 1000 }));
    current.count += count;
    return current.count > max ? Math.ceil((current.until - now) / 1000) : 0;
  };
  return Object.assign(take, { /** Anahtarın sayacını sıfırlar. */ clear: (key: string) => void windows.delete(key) });
}

/**
 * İsteğin geldiği ağ. Railway istemcinin adresini `x-real-ip` başlığında verir ve istemcinin yolladığını ezer;
 * `x-forwarded-for`'u istemci kendisi de yazabildiği için ona bakılmaz. Başlık yoksa (yerelde) bağlantının adresi.
 * IPv6'da bir ev ya da telefon adresin son yarısını istediği gibi değiştirebilir, o yüzden ilk yarısı sayılır.
 */
export function networkOf(c: Context): string {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  const address = (c.req.header("x-real-ip") ?? env?.incoming?.socket?.remoteAddress ?? "").trim().toLowerCase();
  const ipv4 = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)?.[1];
  if (ipv4 || !address.includes(":")) return ipv4 ?? address;
  const [start = "", end] = address.split("::");
  const groups = start.split(":").filter(Boolean);
  const rest = end?.split(":").filter(Boolean) ?? [];
  const all = end === undefined ? groups : [...groups, ...Array<string>(Math.max(0, 8 - groups.length - rest.length)).fill("0"), ...rest];
  return all.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

const SIGN_IN_PATHS = /^\/api\/auth\/(sign-in\/|sign-up\/|change-password$|new-password(\/|$)|oauth2\/(authorize|consent)$)/;

/** Giriş ve yetki uçlarının sınırı. Sayfa olarak açılan istek giriş sayfasına döner, kişi ham bir yanıt görmez. */
export function limitAuth(): MiddlewareHandler {
  const signIn = createLimiter(LIMITS.signIn);
  const others = createLimiter(LIMITS.auth);
  return async (c, next) => {
    const wait = (SIGN_IN_PATHS.test(c.req.path) ? signIn : others)(networkOf(c));
    if (wait === 0) return next();
    if (c.req.method === "GET" && c.req.header("accept")?.includes("text/html")) {
      c.header("Retry-After", String(wait));
      return c.redirect(`${PAGE.signIn}?error=too_many_requests`);
    }
    return tooManyRequests(c, wait);
  };
}

const again = (seconds: number) => `${seconds < 90 ? `${seconds} saniye` : `${Math.ceil(seconds / 60)} dakika`} sonra yeniden dene.`;
/** Sitede de asistanda da gösterilen cümle. */
export const waitMessage = (seconds: number) => `Kısa sürede çok fazla istek geldi. ${again(seconds)}`;

export function refuse(c: Context, code: string, message: string, wait: number) {
  c.header("Retry-After", String(wait));
  return c.json({ code, message }, 429);
}
/** Hesap olsa da olmasa da aynı cümledir. */
export const tooManyAttempts = (c: Context, wait: number) => refuse(c, "too_many_attempts", `Çok fazla yanlış deneme oldu. ${again(wait)}`, wait);
export const tooManyRequests = (c: Context, wait: number) => refuse(c, "too_many_requests", waitMessage(wait), wait);
