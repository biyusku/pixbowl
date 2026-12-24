import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { APIError } from "better-auth/api";
import type { Db } from "../db/client.ts";
import { OAUTH_SCOPES } from "../scopes.ts";
import { consentState } from "../services/consents.ts";
import type { Auth } from "./auth.ts";
import { isShown } from "./shown-account.ts";

export type ConsentRequest = {
  /** Hesap sağlık verisi için rıza vermiş mi; vermemişse önce o sorulur. */
  hasConsent: boolean;
  /** Bağlanacak hesabın e-postası: tarayıcıda oturumu açık olan. */
  email: string;
  /** İstemcinin kendi beyanı; kimliğini kanıtlamaz. */
  clientName: string | null;
  /** İstemci belgesinin yayınlandığı alan adı. */
  clientHost: string | null;
  /** İzin verilirse yetki kodunun gönderileceği yer. */
  redirectHost: string;
  /** Kod bu bilgisayardaki bir programa mı gidiyor? */
  redirectIsLocal: boolean;
  scopes: string[];
};

/** İmzalı sorgudan, sayfanın kendi eklediği parametreleri ayıklayıp imzayı doğrular. */
async function readSignedQuery(auth: Auth, params: URLSearchParams): Promise<URLSearchParams | null> {
  const signed = new Set(["sig", "ba_param", ...params.getAll("ba_param")]);
  const query = new URLSearchParams([...params].filter(([key]) => signed.has(key)));
  const { secret } = await auth.$context;
  return (await verifyOAuthQueryParams(query.toString(), secret)) ? query : null;
}

/** Onay sayfasında gösterilecek bilgiler. Sorgu değiştirilmiş ya da süresi dolmuşsa null döner. */
export async function readConsentRequest(
  auth: Auth,
  db: Db,
  params: URLSearchParams,
  headers: Headers,
): Promise<ConsentRequest | null> {
  const session = await auth.api.getSession({ headers });
  if (!session) throw new APIError("UNAUTHORIZED", { message: "Oturum açılmalı." });
  const query = await readSignedQuery(auth, params);
  const clientId = query?.get("client_id");
  const redirectUri = query?.get("redirect_uri");
  if (!clientId || !redirectUri || !URL.canParse(redirectUri)) return null;

  // İstemci bilinmiyorsa 404 fırlatır.
  const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers });
  const redirect = new URL(redirectUri);
  return {
    hasConsent: (await consentState({ db, userId: session.user.id })) === "given",
    email: session.user.email,
    clientName: client.client_name ?? null,
    clientHost: URL.canParse(clientId) ? new URL(clientId).host : null,
    // Özel şemalı adreslerin (com.ornek.app:/geri) alan adı yoktur, tamamı gösterilir.
    redirectHost: redirect.host || redirectUri,
    redirectIsLocal: ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname),
    // Kapsam belirtilmemişse sunucu hepsini vermeye niyetlenir; ekranda da hepsi görünsün.
    scopes: query?.get("scope")?.split(" ").filter(Boolean) ?? [...OAUTH_SCOPES],
  };
}

/**
 * Claude'un her bağlanışında onay sorulur. Kütüphane, daha önce izin vermiş hesabı onaysız bağlardı; tarayıcıda o sırada
 * hangi hesap açıksa Claude ona, kişi görmeden, bağlanmış olurdu.
 */
export function askEveryTime(request: Request): Request {
  const url = new URL(request.url);
  const asksSignIn = url.searchParams.get("prompt")?.split(" ").includes("login");
  url.searchParams.set("prompt", asksSignIn ? "login consent" : "consent");
  return new Request(url, request);
}

/** Onay verilirken oturumdaki hesap; artık sayfada görünen hesap değilse yok. */
export async function shownUserId(auth: Auth, headers: Headers): Promise<string | undefined> {
  const session = await auth.api.getSession({ headers });
  return session !== null && isShown(headers, session.user.email) ? session.user.id : undefined;
}
