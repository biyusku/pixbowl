import { createHash, createHmac, randomBytes } from "node:crypto";
import { createAuth, OWNER_ID } from "../src/server/auth/auth.ts";
import { loadConfig } from "../src/server/config.ts";
import { createApp } from "../src/server/http/app.ts";
import type { RegisterTools } from "../src/server/mcp/handler.ts";
import { addUser, openTestDatabase } from "./database.ts";
import { GOOGLE_CLIENT } from "./google.ts";

export const APP_URL = "https://beslenme.test";
export const MCP_URL = `${APP_URL}/mcp`;
export const SETUP_TOKEN = "dogru-kurulum-anahtari-en-az-32-karakter";

/** https://claude.ai/oauth/mcp-oauth-client-metadata adresinden 2026-12-19'da alındığı haliyle. */
export const CLAUDE_CLIENT = {
  client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
  client_name: "Claude",
  client_uri: "https://claude.ai",
  redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
  grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

/** https://claude.ai/oauth/claude-code-client-metadata, aynı gün. */
export const CLAUDE_CODE_CLIENT = {
  client_id: "https://claude.ai/oauth/claude-code-client-metadata",
  client_name: "Claude Code",
  client_uri: "https://claude.ai",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  application_type: "native",
  token_endpoint_auth_method: "none",
};

const CLIENT_DOCUMENTS = new Map([CLAUDE_CLIENT, CLAUDE_CODE_CLIENT].map((doc) => [doc.client_id, doc]));

type Options = { setupToken?: string; registerTools?: RegisterTools; webRoot?: string; connections?: number };

/** Üretimdeki uygulamanın aynısı; yalnızca veritabanı teste ait ve istemci belgesi ağdan gelmiyor. */
export async function startApp({ setupToken, registerTools, webRoot, connections }: Options = {}) {
  const config = loadConfig({
    APP_URL,
    // Uygulamaya bağlantı değil havuz verilir; adres yalnızca zorunlu olduğu için yazılı.
    DATABASE_URL: "postgres://localhost/yok",
    BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
    ...GOOGLE_CLIENT,
    SETUP_TOKEN: setupToken,
  });
  const db = await openTestDatabase({ max: connections });
  const fetchedDocuments: string[] = [];
  const auth = createAuth({
    config,
    db,
    fetchClientMetadata: async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      fetchedDocuments.push(url);
      // Bilinmeyen adres, adı "Claude" olan geçerli bir belge verir: yabancı istemci de bunu yapabilir.
      return Response.json(CLIENT_DOCUMENTS.get(url) ?? { ...CLAUDE_CLIENT, client_id: url });
    },
  });
  await auth.$context;
  const app = createApp({ config, auth, db, registerTools, webRoot });
  const fetchApp = async (url: string | URL, init?: RequestInit) =>
    app.fetch(new Request(new URL(url, APP_URL), init));

  /**
   * Passkey töreni olmadan oturum açar. Yalnızca test klasöründe durur ve doğrudan veritabanına
   * yazar; üretim kodunda karşılığı yoktur. Kullanıcı yoksa önce o açılır.
   */
  async function signIn(userId: string = OWNER_ID): Promise<string> {
    await addUser(db, userId);
    const context = await auth.$context;
    const session = await context.internalAdapter.createSession(userId);
    const signature = createHmac("sha256", config.secret).update(session.token).digest("base64");
    return `${context.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${signature}`)}`;
  }

  return { app, auth, config, db, fetch: fetchApp, signIn, fetchedDocuments };
}

export type TestApp = Awaited<ReturnType<typeof startApp>>;

export function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/** Kullanıcının tarayıcıda yaptığı kısım: yetkilendirme adresini açar, gerekirse izin verir. */
export async function approve(app: TestApp, authorizationUrl: URL, cookie: string): Promise<URL> {
  const response = await app.fetch(authorizationUrl, { headers: { cookie }, redirect: "manual" });
  const location = new URL(response.headers.get("location") ?? "", APP_URL);
  if (location.pathname !== "/onay") return location;

  const consent = await app.fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { cookie, origin: APP_URL, "content-type": "application/json" },
    body: JSON.stringify({ accept: true, oauth_query: location.search.slice(1) }),
  });
  const { url } = (await consent.json()) as { url?: string };
  if (!url) throw new Error(`Onay reddedildi: ${consent.status}`);
  return new URL(url);
}

type AuthorizeOptions = { scope?: string; resource?: string; challenge?: string; client?: typeof CLAUDE_CLIENT };

export function authorizeUrl({
  scope = "nutrition:read nutrition:write offline_access",
  resource = MCP_URL,
  challenge,
  client = CLAUDE_CLIENT,
}: AuthorizeOptions): URL {
  const url = new URL("/api/auth/oauth2/authorize", APP_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: client.redirect_uris[0] ?? "",
    scope,
    state: "durum",
    resource,
    ...(challenge && { code_challenge: challenge, code_challenge_method: "S256" }),
  }).toString();
  return url;
}

export async function requestToken(app: TestApp, params: Record<string, string>) {
  const response = await app.fetch("/api/auth/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLAUDE_CLIENT.client_id, ...params }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** Yetkilendirmeden belirtece kadar bütün akış. */
export async function obtainTokens(app: TestApp, { userId, ...options }: { scope?: string; userId?: string } = {}) {
  const { verifier, challenge } = pkce();
  const callback = await approve(app, authorizeUrl({ ...options, challenge }), await app.signIn(userId));
  const { status, body } = await requestToken(app, {
    grant_type: "authorization_code",
    code: callback.searchParams.get("code") ?? "",
    redirect_uri: CLAUDE_CLIENT.redirect_uris[0] ?? "",
    code_verifier: verifier,
    resource: MCP_URL,
  });
  if (status !== 200) throw new Error(`Belirteç alınamadı: ${status} ${JSON.stringify(body)} (${callback})`);
  return body as { access_token: string; refresh_token?: string; scope: string; expires_in: number };
}

export async function callMcp(app: TestApp, accessToken: string | undefined, message: object) {
  return app.fetch(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
      ...(accessToken && { authorization: `Bearer ${accessToken}` }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...message }),
  });
}

export const callTool = (app: TestApp, token: string | undefined, name: string) =>
  callMcp(app, token, { method: "tools/call", params: { name, arguments: {} } });
