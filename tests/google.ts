/**
 * Testlerde Google'ın yerine geçen parça. Sunucunun Google'a attığı istekleri `fetch` düzeyinde karşılar, yani üretim kodu
 * onu bilmez: aynı adrese aynı isteği atar. Tarayıcı testinde sunucu ayrı bir süreçtir, orada `browser/google-server.ts` kurar.
 */
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";

export const GOOGLE_CLIENT = { GOOGLE_CLIENT_ID: "sahte-istemci.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "sahte-google-anahtari" };

/** Google hesabı. `sub` kalıcı numaradır; e-posta ve ad değişebilir. */
export type Person = { sub: string; email: string; name?: string; email_verified?: boolean };

const PICTURE = "https://lh3.googleusercontent.com/resim-adresi";
/** Google'ın verdiği belirteçler; veritabanında ve günlükte aranır. */
export const GOOGLE_TOKENS = { access: "ya29.google-erisim", refresh: "1//google-yenileme" };

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KEY = { kid: "sahte", alg: "RS256", use: "sig" };
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** Google'ın gerçekten imzaladığı kimlik belirteci. */
export function idToken(person: Person, nonce: string | null = null) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ ...KEY, typ: "JWT" })}.${encode({
    iss: "https://accounts.google.com",
    aud: GOOGLE_CLIENT.GOOGLE_CLIENT_ID,
    azp: GOOGLE_CLIENT.GOOGLE_CLIENT_ID,
    iat: now,
    exp: now + 3600,
    email_verified: true,
    picture: PICTURE,
    ...(nonce && { nonce }),
    ...person,
  })}`;
  return `${body}.${sign("sha256", Buffer.from(body), privateKey).toString("base64url")}`;
}

/** Kişinin Google'ın sayfasında hesabını seçmesi: sunucunun verdiği adresten, tarayıcının döneceği adres. */
export function chooseAccount(authorizationUrl: string, person: Person): string {
  const { searchParams: asked } = new URL(authorizationUrl);
  const code = encode({ person, challenge: asked.get("code_challenge"), redirect: asked.get("redirect_uri"), nonce: asked.get("nonce"), id: randomUUID() });
  return backFrom(authorizationUrl, { code });
}

/** Kişinin vazgeçmesi ya da Google'ın hata vermesi. */
export const backFrom = (authorizationUrl: string, answer: Record<string, string>): string => {
  const { searchParams: asked } = new URL(authorizationUrl);
  return `${asked.get("redirect_uri")}?${new URLSearchParams({ state: asked.get("state") ?? "", ...answer })}`;
};

const used = new Set<string>();

/** Google'ın belirteç ucu: istemciyi, PKCE'yi ve dönüş adresini denetler, kodu bir kez kabul eder. */
function exchange(form: URLSearchParams): Response {
  const code = form.get("code") ?? "";
  const { person, challenge, redirect, nonce } = JSON.parse(Buffer.from(code, "base64url").toString()) as {
    person: Person;
    challenge: string;
    redirect: string;
    nonce: string | null;
  };
  const valid =
    form.get("grant_type") === "authorization_code" &&
    form.get("client_id") === GOOGLE_CLIENT.GOOGLE_CLIENT_ID &&
    form.get("client_secret") === GOOGLE_CLIENT.GOOGLE_CLIENT_SECRET &&
    form.get("redirect_uri") === redirect &&
    createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url") === challenge &&
    !used.has(code);
  if (!valid) return Response.json({ error: "invalid_grant" }, { status: 400 });
  used.add(code);
  return Response.json({
    access_token: GOOGLE_TOKENS.access,
    refresh_token: GOOGLE_TOKENS.refresh,
    id_token: idToken(person, nonce),
    expires_in: 3599,
    scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
    token_type: "Bearer",
  });
}

const real = globalThis.fetch;

/** `globalThis.fetch`'in yerine geçer. Google'ın bilinen iki adresi dışındaki istek gerçek ağa gider. */
export const fetchWithFakeGoogle: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  if (request.url === "https://oauth2.googleapis.com/token") return exchange(new URLSearchParams(await request.text()));
  if (request.url === "https://www.googleapis.com/oauth2/v3/certs") {
    return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), ...KEY }] });
  }
  return real(request);
};
