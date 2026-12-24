import type { BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { Config } from "../config.ts";
import { user } from "../db/auth-schema.ts";
import type { Db } from "../db/client.ts";
import { unexpectedError } from "../unexpected-error.ts";
import type { Auth } from "./auth.ts";

export const GOOGLE_RETURN_PATH = "/api/auth/callback/google";

/** Google ile giriş. Kimlik Google'ın kalıcı numarasıdır (`sub`); e-posta yalnızca gösterilir ve hesap aramada kullanılmaz. */
export const googleProvider = ({ google }: Config) =>
  ({
    ...google,
    // Ortak bilgisayarda açık duran hesaba sessizce girilmesin.
    prompt: "select_account",
    // İzin yalnızca openid, email ve profile; Google'a daha önce verilmiş başka izinler eklenmez.
    includeGrantedScopes: false,
    disableIdTokenSignIn: true,
    // Adını ya da e-postasını Google'da değiştiren kişi yenisini görür.
    overrideUserInfoOnSignIn: true,
    mapProfileToUser: () => ({ image: undefined }),
  }) satisfies NonNullable<BetterAuthOptions["socialProviders"]>["google"];

/** Google'a sonradan hiçbir istek atılmaz: belirteçleri saklanmaz. */
export const WITHOUT_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scope: null,
};

type Identity = { email?: string; emailVerified?: boolean };

/** Google'ın doğrulanmamış dediği e-postayla hesap açılmaz. */
export async function requireVerifiedEmail({ emailVerified }: Identity) {
  if (!emailVerified) throw new APIError("FORBIDDEN", { code: "email_not_verified", message: "E-posta doğrulanmamış" });
}

/**
 * Hesabı olan kişi yeni bir e-postayla geldi. Doğrulanmamışsa ya da başka bir hesapta yazılıysa eskisi kalır: e-posta
 * hesaplar arasında tektir, yazmaya kalkmak girişi hatayla keserdi.
 */
export async function keepEmailIfTaken(db: Db, { email, emailVerified }: Identity) {
  if (email === undefined) return undefined;
  const taken = emailVerified ? await db.select({ id: user.id }).from(user).where(eq(user.email, email)) : [];
  return emailVerified && taken.length === 0 ? undefined : { data: { email: undefined, emailVerified: undefined } };
}

/**
 * Google'dan dönüş. Kişi buraya tarayıcıyla gelir; ne olursa olsun bir sayfa görmelidir. Kütüphane, isteğini tanımadığı
 * dönüşü (süresi geçmiş, ikinci kez kullanılmış) genel hata sayfasına yollar; giriş yeniden denenebilsin diye giriş sayfasına çevrilir.
 */
export async function returnFromGoogle(auth: Auth, request: Request): Promise<Response> {
  try {
    const response = await auth.handler(request);
    const location = new URL(response.headers.get("location") ?? "/hata", request.url);
    if (location.pathname !== "/hata") return response;
    return toSignIn(location.searchParams.get("error"));
  } catch (error) {
    unexpectedError("http_error", { method: request.method, path: GOOGLE_RETURN_PATH }, error);
    return toSignIn("server_error");
  }
}

const toSignIn = (error: string | null) =>
  new Response(null, { status: 302, headers: { location: `/giris?${new URLSearchParams({ error: error ?? "server_error" })}` } });
