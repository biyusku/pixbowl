/** ChatGPT, yayındaki belgesiyle olduğu gibi: keşiften kayda, yenilemeye ve bağlantıyı kesmeye kadar. */
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import { expect, test, vi } from "vitest";
import * as schema from "../src/server/db/auth-schema.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { ClaudeLikeProvider } from "./claude-client.ts";
import {
  APP_URL, approve, authorizeUrl, callTool, CHATGPT_CLIENT, CLAUDE_CLIENT, type ClientDocument, MCP_URL, obtainTokens, pkce, requestToken, startApp, type TestApp,
} from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { addConnection } from "./neighbor.ts";
import { freeEntry } from "./services/helpers.ts";

const works = async (app: TestApp, token: unknown) => (await callTool(app, String(token), "get_meta")).status;
const refresh = (app: TestApp, client: ClientDocument, token: unknown) =>
  requestToken(app, { client_id: client.client_id, grant_type: "refresh_token", refresh_token: String(token), resource: MCP_URL });

/** ChatGPT'nin sabit adresi ve onu kullanamadığında istediği adres. */
const SECOND_CLIENT = { ...CHATGPT_CLIENT, client_id: "https://chatgpt.com/oauth/baglanti_01-Ab/client.json", redirect_uris: ["https://chatgpt.com/connector/oauth/baglanti_01-Ab"] };

test.each([
  ["sabit", CHATGPT_CLIENT],
  ["bağlantıya özel", SECOND_CLIENT],
])("resmî istemciyle keşif, onay, log_entries, yenileme ve bağlantıyı kesme: %s belge", async (_, document) => {
  const app = await startApp({ documents: [document] });
  const { call, cookie } = await startSite(app, "ayla");
  const [redirect = ""] = document.redirect_uris;
  const authProvider = new ClaudeLikeProvider(document.client_id, redirect);
  const newTransport = () => new StreamableHTTPClientTransport(new URL(MCP_URL), { authProvider, fetch: app.fetch });
  const newClient = () => new Client({ name: "ChatGPT", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });

  const transport = newTransport();
  await expect(newClient().connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);
  expect(authProvider.authorizationUrl?.searchParams.get("client_id")).toBe(document.client_id);
  expect(authProvider.authorizationUrl?.searchParams.get("resource")).toBe(MCP_URL);
  const callback = await approve(app, authProvider.authorizationUrl!, cookie);
  expect(`${callback.origin}${callback.pathname}`).toBe(redirect);
  await transport.finishAuth(callback.searchParams);
  const tokens = authProvider.tokens();
  expect(tokens?.scope?.split(" ").sort()).toEqual(["nutrition:read", "nutrition:write", "offline_access"]);

  const client = newClient();
  await client.connect(newTransport());
  const written = await client.callTool({ name: "log_entries", arguments: { client_request_id: "c1", entries: [freeEntry()] } });
  expect(written.isError).toBeFalsy();
  expect((await call("GET", "/api/connections")).data.connections).toMatchObject([{ name: "ChatGPT", connected_since: expect.any(String) }]);

  const renewed = await refresh(app, document, tokens?.refresh_token);
  expect(renewed.status).toBe(200);
  expect(await works(app, renewed.body.access_token)).toBe(200);

  const [connection] = (await call("GET", "/api/connections")).data.connections;
  expect((await call("DELETE", `/api/connections/${connection.id}`)).status).toBe(200);
  expect(await works(app, renewed.body.access_token)).toBe(401);
  expect((await refresh(app, document, renewed.body.refresh_token)).body).toMatchObject({ error: "invalid_grant" });
});

test("none desteklemeyen belgeyle belirteç verilmez", async () => {
  const signedOnly = { ...CHATGPT_CLIENT, token_endpoint_auth_methods_supported: ["private_key_jwt"] };
  const app = await startApp({ documents: [signedOnly] });
  await expect(obtainTokens(app, { client: signedOnly })).rejects.toThrow("invalid_client");
});

test("boyu sınırı aşan belge reddedilir", async () => {
  const big = { ...CHATGPT_CLIENT, tos_uri: `https://chatgpt.com/${"a".repeat(5 * 1024)}` };
  const app = await startApp({ documents: [big] });
  const response = await app.fetch(authorizeUrl({ client: big, challenge: pkce().challenge }), { headers: { cookie: await app.signIn() } });
  expect([response.status, await response.text()]).toEqual([400, expect.stringContaining("5KB")]);
  expect(await app.db.select().from(schema.oauthClient)).toEqual([]);
});

test.each(["Claude", "ChatGPT"])("bir kişide ikisi birlikte bağlı durur; biri kesilince öteki çalışır: %s kesilir", async (cut) => {
  const app = await startApp();
  const { call } = await startSite(app, "ayla");
  const apps = [];
  for (const [name, client] of [["Claude", CLAUDE_CLIENT], ["ChatGPT", CHATGPT_CLIENT]] as const) {
    apps.push({ name, client, tokens: await obtainTokens(app, { userId: "ayla", client }) });
    vi.setSystemTime("2026-12-19T12:01:00Z");
  }
  for (const { name, tokens } of apps) expect(await works(app, tokens.access_token), name).toBe(200);
  const { connections } = (await call("GET", "/api/connections")).data as { connections: { id: string; name: string }[] };
  expect(connections.map(({ name }) => name)).toEqual(["Claude", "ChatGPT"]);
  await call("DELETE", `/api/connections/${connections.find(({ name }) => name === cut)?.id}`);
  for (const { name, client, tokens } of apps) {
    expect(await works(app, tokens.access_token), name).toBe(name === cut ? 401 : 200);
    expect((await refresh(app, client, tokens.refresh_token)).status === 200, name).toBe(name !== cut);
  }
});

/** ChatGPT `iss`'i her yanıtta bulamazsa sabit dönüş adresini kullanmaz; metadata'dakinden bir karakter farklıysa yanıtı reddeder. */
test("izin, red ve hata dönüşlerinin hepsinde, metadata'daki issuer ile aynı iss vardır", async () => {
  const app = await startApp();
  const metadata = (await (await app.fetch("/.well-known/oauth-authorization-server/api/auth")).json()) as { issuer: string; authorization_response_iss_parameter_supported: boolean };
  expect(metadata.authorization_response_iss_parameter_supported).toBe(true);
  const cookie = await app.signIn();
  const { challenge } = pkce();
  const expectIssued = (returned: URL, expected: object) => {
    expect(returned.href).toMatch(new RegExp(`^${CHATGPT_CLIENT.redirect_uris[0]}\\?`));
    expect(Object.fromEntries(returned.searchParams)).toMatchObject({ iss: metadata.issuer, state: "durum", ...expected });
    expect(returned.searchParams.getAll("iss")).toHaveLength(1);
  };

  expectIssued(await approve(app, authorizeUrl({ client: CHATGPT_CLIENT, challenge }), cookie), { code: expect.any(String) });

  const asked = await app.fetch(authorizeUrl({ client: CHATGPT_CLIENT, challenge }), { headers: { cookie } });
  const page = new URL(asked.headers.get("location") ?? "", APP_URL);
  const denied = await app.fetch("/api/auth/oauth2/consent", {
    method: "POST",
    headers: { cookie, origin: APP_URL, "content-type": "application/json", ...shownAccount("ben@ornek.test") },
    body: JSON.stringify({ accept: false, oauth_query: page.search.slice(1) }),
  });
  expectIssued(new URL(((await denied.json()) as { url: string }).url), { error: "access_denied" });

  const wrong: [string, (url: URL) => void][] = [
    ["invalid_scope", ({ searchParams }) => searchParams.set("scope", "nutrition:read openid")],
    ["invalid_target", ({ searchParams }) => searchParams.set("resource", "https://baska.test/mcp")],
    ["invalid_request", ({ searchParams }) => searchParams.delete("code_challenge")],
    ["invalid_request", ({ searchParams }) => searchParams.set("code_challenge_method", "plain")],
    ["invalid_request", ({ searchParams }) => searchParams.delete("response_type")],
  ];
  for (const [error, spoil] of wrong) {
    const url = authorizeUrl({ client: CHATGPT_CLIENT, challenge });
    spoil(url);
    // Oturum olsun olmasın, hata istemciye kişi giriş yapmadan döner.
    for (const headers of [{ cookie }, undefined]) {
      const response = await app.fetch(url, { headers });
      expectIssued(new URL(response.headers.get("location") ?? "", APP_URL), { error });
    }
  }
});

test("adını Claude ya da ChatGPT diye beyan eden, listede olmayan istemci adresiyle anılır ve belirteci geçmez", async () => {
  const app = await startApp();
  const { call, me } = await startSite(app, "ayla");
  const clientId = "https://kotu.example/oauth/client.json";
  // Bugün böyle bir satır yazılamaz; elle konur.
  await addConnection(me, "eski-izin", clientId);
  const names = (await call("GET", "/api/connections")).data.connections.map(({ name }: { name: string }) => name);
  expect(names).toEqual(["kotu.example"]);
  expect((await call("GET", "/api/export")).data.connections).toMatchObject([{ name: "kotu.example" }]);
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: `${APP_URL}/api/auth`, sub: "ayla", azp: clientId, scope: "nutrition:read", iat: now, exp: now + 600, aud: MCP_URL };
  const { token } = await app.auth.api.signJWT({ body: { payload: claims } });
  expect(await works(app, token)).toBe(401);
});
