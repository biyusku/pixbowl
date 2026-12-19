import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { OAUTH_SCOPES } from "../scopes.ts";
import type { Auth } from "./auth.ts";

export type ConsentRequest = {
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
  params: URLSearchParams,
  headers: Headers,
): Promise<ConsentRequest | null> {
  const query = await readSignedQuery(auth, params);
  const clientId = query?.get("client_id");
  const redirectUri = query?.get("redirect_uri");
  if (!clientId || !redirectUri || !URL.canParse(redirectUri)) return null;

  // Oturum yoksa 401, istemci bilinmiyorsa 404 fırlatır.
  const client = await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers });
  const redirect = new URL(redirectUri);
  return {
    clientName: client.client_name ?? null,
    clientHost: URL.canParse(clientId) ? new URL(clientId).host : null,
    // Özel şemalı adreslerin (com.ornek.app:/geri) alan adı yoktur, tamamı gösterilir.
    redirectHost: redirect.host || redirectUri,
    redirectIsLocal: ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname),
    // Kapsam belirtilmemişse sunucu hepsini vermeye niyetlenir; ekranda da hepsi görünsün.
    scopes: query?.get("scope")?.split(" ").filter(Boolean) ?? [...OAUTH_SCOPES],
  };
}
