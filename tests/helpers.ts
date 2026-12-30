import { createHash, randomBytes } from "node:crypto";
import { createAuth } from "../src/server/auth/auth.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { loadConfig } from "../src/server/config.ts";
import { createApp } from "../src/server/http/app.ts";
import type { RegisterTools } from "../src/server/mcp/handler.ts";
import { CONTROLLER } from "./controller.ts";
import { addUser, ME, openTestDatabase } from "./database.ts";
import { openSession } from "./session.ts";

export const APP_URL = "https://beslenme.test";
export const MCP_URL = `${APP_URL}/mcp`;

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

/** https://chatgpt.com/oauth/client.json adresinden 2026-12-30'da alındığı haliyle. */
export const CHATGPT_CLIENT = {
  client_id: "https://chatgpt.com/oauth/client.json",
  client_uri: "https://chatgpt.com/",
  client_ip_ranges_uri: "https://openai.com/chatgpt-connectors-oauth.json",
  redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
  client_name: "ChatGPT",
  logo_uri: "https://persistent.oaistatic.com/sonic/misc/openai-logo.png",
  token_endpoint_auth_method: "private_key_jwt",
  token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
  grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
  response_types: ["code"],
  token_endpoint_auth_signing_alg: "RS256",
  jwks_uri: "https://chatgpt.com/oauth/jwks.json",
};

export type ClientDocument = { client_id: string; redirect_uris: string[] };
const CLIENT_DOCUMENTS = new Map<string, ClientDocument>([CLAUDE_CLIENT, CLAUDE_CODE_CLIENT, CHATGPT_CLIENT].map((doc) => [doc.client_id, doc]));

type Options = { registerTools?: RegisterTools; webRoot?: string; connections?: number; /** Ağdan gelecek öteki istemci belgeleri. */ documents?: ClientDocument[] };

/** Üretimdeki uygulamanın aynısı; yalnızca veritabanı teste ait ve istemci belgesi ağdan gelmiyor. */
export async function startApp({ registerTools, webRoot, connections, documents = [] }: Options = {}) {
  const config = loadConfig({
    APP_URL,
    // Uygulamaya bağlantı değil havuz verilir; adres yalnızca zorunlu olduğu için yazılı.
    DATABASE_URL: "postgres://localhost/yok",
    BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
    ...CONTROLLER,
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
      return Response.json(documents.find(({ client_id }) => client_id === url) ?? CLIENT_DOCUMENTS.get(url) ?? { ...CLAUDE_CLIENT, client_id: url });
    },
  });
  await auth.$context;
  const app = createApp({ config, auth, db, registerTools, webRoot });
  const fetchApp = async (url: string | URL, init?: RequestInit) =>
    app.fetch(new Request(new URL(url, APP_URL), init));

  /** Parola sormadan oturum açar; kişi yoksa önce o açılır. Tarayıcının göndereceği çerez başlığını verir. */
  async function signIn(userId: string = ME): Promise<string> {
    await addUser(db, userId);
    const { name, value } = await openSession(auth, config.secret, userId);
    return `${name}=${value}`;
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
  if (location.pathname !== "/app/consent") return location;

  const { email } = (await (await app.fetch(`/api/consent${location.search}`, { headers: { cookie } })).json()) as { email: string };
  const consent = await app.fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { cookie, origin: APP_URL, "content-type": "application/json", ...shownAccount(email) },
    body: JSON.stringify({ accept: true, oauth_query: location.search.slice(1) }),
  });
  const { url } = (await consent.json()) as { url?: string };
  if (!url) throw new Error(`Onay reddedildi: ${consent.status}`);
  return new URL(url);
}

type AuthorizeOptions = { scope?: string; resource?: string; challenge?: string; client?: ClientDocument };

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

/** Yetkilendirmeden belirtece kadar bütün akış; `cookie` verilmezse `userId` için oturum açılır. */
export async function obtainTokens(app: TestApp, { userId, cookie, client = CLAUDE_CLIENT, ...options }: { scope?: string; userId?: string; cookie?: string; client?: ClientDocument } = {}) {
  const { verifier, challenge } = pkce();
  const callback = await approve(app, authorizeUrl({ ...options, client, challenge }), cookie ?? (await app.signIn(userId)));
  const { status, body } = await requestToken(app, {
    client_id: client.client_id,
    grant_type: "authorization_code",
    code: callback.searchParams.get("code") ?? "",
    redirect_uri: client.redirect_uris[0] ?? "",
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

export const callTool = (app: TestApp, token: string | undefined, name: string, args: object = {}) =>
  callMcp(app, token, { method: "tools/call", params: { name, arguments: args } });
