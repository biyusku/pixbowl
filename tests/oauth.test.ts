import { makeSignature } from "better-auth/crypto";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import * as schema from "../src/server/db/auth-schema.ts";
import { ME } from "./database.ts";
import {
  APP_URL,
  approve,
  authorizeUrl,
  callMcp,
  callTool,
  CLAUDE_CLIENT,
  CLAUDE_CODE_CLIENT,
  MCP_URL,
  obtainTokens,
  pkce,
  requestToken,
  startApp,
  type TestApp,
} from "./helpers.ts";

let app: TestApp;
beforeAll(async () => {
  app = await startApp();
});
afterEach(() => {
  vi.useRealTimers();
});

const getJson = async (path: string) => {
  const response = await app.fetch(path);
  expect(response.status, path).toBe(200);
  return (await response.json()) as Record<string, unknown>;
};

describe("keşif", () => {
  test("kimliksiz istek 401 ve metadata adresini döner", async () => {
    const response = await callMcp(app, undefined, { method: "tools/list" });
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)?.[1];
    expect(metadataUrl).toMatch(new RegExp(`^${APP_URL}/\\.well-known/oauth-protected-resource`));
    expect(challenge).toContain('scope="nutrition:read nutrition:write"');
    // Başlıktaki adres gerçekten açılıyor mu?
    expect(await getJson(metadataUrl ?? "")).toMatchObject({ resource: MCP_URL });
  });

  test.each(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"])(
    "korunan kaynak metadata'sı: %s",
    async (path) => {
      const metadata = await getJson(path);
      expect(metadata.resource).toBe(MCP_URL);
      expect(metadata.scopes_supported).toEqual(expect.arrayContaining(["nutrition:read", "nutrition:write"]));
      expect(metadata.authorization_servers).toEqual([`${APP_URL}/api/auth`]);
    },
  );

  test("yetkilendirme sunucusu metadata'sı Claude'un aradığı değerleri duyurur", async () => {
    const metadata = await getJson("/.well-known/oauth-authorization-server/api/auth");
    expect(metadata).toMatchObject({
      issuer: `${APP_URL}/api/auth`,
      client_id_metadata_document_supported: true,
      authorization_endpoint: `${APP_URL}/api/auth/oauth2/authorize`,
      token_endpoint: `${APP_URL}/api/auth/oauth2/token`,
    });
    expect(metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(metadata.scopes_supported).toEqual(["nutrition:read", "nutrition:write", "offline_access"]);
    expect(metadata.token_endpoint_auth_methods_supported).toEqual(["none"]);
    // DCR kapalı: herkese açık kayıt ucu yok.
    expect(metadata).not.toHaveProperty("registration_endpoint");
  });
});

describe("akış", () => {
  test("PKCE ile yetkilendirme, kod değişimi ve get_meta", async () => {
    const tokens = await obtainTokens(app);
    expect(tokens.scope.split(" ").sort()).toEqual(["nutrition:read", "nutrition:write", "offline_access"]);
    const response = await callTool(app, tokens.access_token, "get_meta");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('"time_zone":"Europe/Istanbul"');
  });

  test("yenileme belirteci döndürülür, eskisi reddedilir ve bütün aile iptal olur", async () => {
    const first = await obtainTokens(app);
    const refresh = (token?: string) =>
      requestToken(app, { grant_type: "refresh_token", refresh_token: token ?? "", resource: MCP_URL });

    const second = await refresh(first.refresh_token);
    expect(second.status).toBe(200);
    expect(second.body.refresh_token).toEqual(expect.any(String));
    expect(second.body.refresh_token).not.toBe(first.refresh_token);
    expect((await callTool(app, String(second.body.access_token), "get_meta")).status).toBe(200);

    expect(await refresh(first.refresh_token)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
    // Eski belirtecin yeniden kullanılması çalınma belirtisi sayılır.
    expect(await refresh(String(second.body.refresh_token))).toMatchObject({ body: { error: "invalid_grant" } });
  });

  test("offline_access istenmezse yenileme belirteci verilmez", async () => {
    expect(await obtainTokens(app, { scope: "nutrition:read" })).not.toHaveProperty("refresh_token");
  });

  test("Claude Code rastgele bir yerel kapıyla dönebilir", async () => {
    const url = authorizeUrl({ client: CLAUDE_CODE_CLIENT, challenge: pkce().challenge });
    url.searchParams.set("redirect_uri", "http://localhost:53817/callback");
    const callback = await approve(app, url, await app.signIn());
    expect(callback.origin).toBe("http://localhost:53817");
    expect(callback.searchParams.get("code")).toBeTruthy();
  });
});

describe("reddedilenler", () => {
  test("PKCE'siz yetkilendirme isteği", async () => {
    const callback = await approve(app, authorizeUrl({}), await app.signIn());
    expect(callback.searchParams.get("code")).toBeNull();
    expect(callback.searchParams.get("error")).toBe("invalid_request");
  });

  test("yanlış code_verifier", async () => {
    const callback = await approve(app, authorizeUrl({ challenge: pkce().challenge }), await app.signIn());
    const code = callback.searchParams.get("code");
    expect(code).toBeTruthy();
    const { status } = await requestToken(app, {
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: CLAUDE_CLIENT.redirect_uris[0] ?? "",
      code_verifier: pkce().verifier,
      resource: MCP_URL,
    });
    expect(status).toBeGreaterThanOrEqual(400);
  });

  test("başka bir resource için belirteç istenemez", async () => {
    const url = authorizeUrl({ challenge: pkce().challenge, resource: "https://baska.test/mcp" });
    const callback = await approve(app, url, await app.signIn());
    expect(callback.searchParams.get("code")).toBeNull();
    expect(callback.searchParams.get("error")).toBe("invalid_target");
  });

  test("başka bir resource için kesilmiş belirteç", async () => {
    // Sunucunun kendi anahtarıyla imzalanır; iki belirteç arasındaki tek fark `aud`.
    const sign = async (aud: string) => {
      const now = Math.floor(Date.now() / 1000);
      const payload = {
        iss: `${APP_URL}/api/auth`,
        sub: ME,
        azp: CLAUDE_CLIENT.client_id,
        scope: "nutrition:read",
        iat: now,
        exp: now + 600,
        aud,
      };
      return (await app.auth.api.signJWT({ body: { payload } })).token;
    };
    await obtainTokens(app);
    expect((await callTool(app, await sign(MCP_URL), "get_meta")).status).toBe(200);
    for (const aud of ["https://baska.test/mcp", APP_URL, `${APP_URL}/api/auth`]) {
      expect((await callTool(app, await sign(aud), "get_meta")).status, aud).toBe(401);
    }
  });

  test("süresi dolmuş belirteç", async () => {
    const { access_token, expires_in } = await obtainTokens(app);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + (expires_in - 60) * 1000 });
    expect((await callTool(app, access_token, "get_meta")).status).toBe(200);
    vi.setSystemTime(Date.now() + 120 * 1000);
    const response = await callTool(app, access_token, "get_meta");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("resource_metadata=");
  });

  test("kayıtlı olmayan yönlendirme adresi", async () => {
    const url = authorizeUrl({ challenge: pkce().challenge });
    url.searchParams.set("redirect_uri", "https://kotu.test/geri");
    const location = await approve(app, url, await app.signIn());
    expect(location.host).toBe("beslenme.test");
    expect(location.pathname).toBe("/app/error");
  });

  test("izin verilmeyen Origin ile gelen MCP isteği", async () => {
    const from = (origin: string) => app.fetch(MCP_URL, { method: "POST", headers: { origin } });
    expect((await from("https://kotu.test")).status).toBe(403);
    for (const origin of ["https://claude.ai", "https://claude.com", "https://chatgpt.com"]) expect((await from(origin)).status, origin).toBe(401);
    expect((await from("https://alt.chatgpt.com")).status).toBe(403);
  });

  test("oturum açmış kullanıcı bile elle istemci ya da kaynak ekleyemez", async () => {
    const cookie = await app.signIn();
    const before = (await app.db.select().from(schema.oauthClient)).length;
    for (const path of ["/oauth2/create-client", "/oauth2/register", "/admin/oauth2/resources"]) {
      const response = await app.fetch(`/api/auth${path}`, {
        method: "POST",
        headers: { cookie, origin: APP_URL, "content-type": "application/json" },
        body: JSON.stringify({ redirect_uris: ["https://kotu.test/geri"], client_name: "Claude", identifier: MCP_URL }),
      });
      expect(response.status, path).toBeGreaterThanOrEqual(400);
    }
    expect(await app.db.select().from(schema.oauthClient)).toHaveLength(before);
  });
});

describe("istemci belgesinin adresi", () => {
  const ask = (target: TestApp, clientId: string) => {
    const url = authorizeUrl({ challenge: pkce().challenge });
    url.searchParams.set("client_id", clientId);
    return target.fetch(url);
  };

  test.each([
    ["yabancı alan adı", "https://kotu.example/istemci-1.json"],
    ["alt alan adı", "https://alt.claude.ai/istemci.json"],
    ["claude.ai ile başlayan alan adı", "https://claude.ai.kotu.example/istemci.json"],
    ["claude.ai ile biten alan adı", "https://kotuclaude.ai/istemci.json"],
    ["kullanıcı adı olarak claude.ai", "https://claude.ai@kotu.example/istemci.json"],
    ["başka port", "https://claude.ai:8443/istemci.json"],
    ["http", "http://claude.ai/oauth/mcp-oauth-client-metadata"],
    ["chatgpt.com alt alan adı", "https://alt.chatgpt.com/oauth/client.json"],
    ["chatgpt.com ile başlayan alan adı", "https://chatgpt.com.kotu.example/oauth/client.json"],
    ["chatgpt.com ile biten alan adı", "https://kotuchatgpt.com/oauth/client.json"],
    ["noktası başka harf olan alan adı", "https://chatgptxcom.example/oauth/client.json"],
    ["kullanıcı adı olarak chatgpt.com", "https://chatgpt.com@kotu.example/oauth/client.json"],
    ["chatgpt.com'a kullanıcı adı", "https://biri@chatgpt.com/oauth/client.json"],
    ["chatgpt.com başka port", "https://chatgpt.com:8443/oauth/client.json"],
    ["chatgpt.com http", "http://chatgpt.com/oauth/client.json"],
    ["chatgpt.com'da başka bir dosya", "https://chatgpt.com/share/istemci.json"],
    ["chatgpt.com'da belgeyle biten başka yol", "https://chatgpt.com/share/oauth/client.json"],
    ["chatgpt.com'da belgeyle başlayan başka yol", "https://chatgpt.com/oauth/client.json/baska"],
    ["chatgpt.com'da iki parçalı kimlik", "https://chatgpt.com/oauth/a/b/client.json"],
    ["chatgpt.com'da üst klasör", "https://chatgpt.com/oauth/../client.json"],
    ["chatgpt.com'da sorgulu adres", "https://chatgpt.com/oauth/client.json?a=b"],
    ["chatgpt.com'da sorgudaki yol", "https://chatgpt.com/share?/oauth/client.json"],
  ])("%s indirilmeden ve satır yazılmadan reddedilir", async (_, clientId) => {
    const fresh = await startApp();
    const response = await ask(fresh, clientId);
    expect(response.headers.get("location") ?? "").not.toMatch(/\/(giris|onay)/);
    // Belirteç ucu da istemciyi adresinden tanımaya çalışır.
    const token = await requestToken(fresh, { client_id: clientId, grant_type: "authorization_code", code: "x" });
    expect(token.status).toBeGreaterThanOrEqual(400);
    expect(fresh.fetchedDocuments).toEqual([]);
    expect(await fresh.db.select().from(schema.oauthClient)).toEqual([]);
  });

  test("reddedilen alan adı günlüğe yazılır, yolu yazılmaz", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await ask(await startApp(), "https://kotu.example/gizli-yol.json?a=b");
    expect(warn.mock.calls.flat()).toContain('{"event":"oauth_client_rejected","host":"kotu.example"}');
    expect(warn.mock.calls.flat().join()).not.toContain("gizli-yol");
    warn.mockRestore();
  });

  test.each([CLAUDE_CLIENT, CLAUDE_CODE_CLIENT])("$client_name belgesi kabul edilir", async ({ client_id }) => {
    const fresh = await startApp();
    const url = authorizeUrl({ challenge: pkce().challenge });
    url.searchParams.set("client_id", client_id);
    if (client_id === CLAUDE_CODE_CLIENT.client_id) url.searchParams.set("redirect_uri", "http://localhost:4567/callback");
    const response = await fresh.fetch(url, { headers: { cookie: await fresh.signIn() } });
    expect(new URL(response.headers.get("location") ?? "", APP_URL).pathname).toBe("/app/consent");
    expect(fresh.fetchedDocuments).toEqual([client_id]);
  });
});

describe("onay sayfasının verisi", () => {
  async function openConsentPage() {
    const fresh = await startApp();
    const cookie = await fresh.signIn();
    const response = await fresh.fetch(authorizeUrl({ challenge: pkce().challenge }), { headers: { cookie } });
    return { fresh, cookie, page: new URL(response.headers.get("location") ?? "", APP_URL) };
  }

  test("alan adlarını ve istenen kapsamları verir", async () => {
    const { fresh, cookie, page } = await openConsentPage();
    expect(page.pathname).toBe("/app/consent");
    const response = await fresh.fetch(`/api/consent${page.search}`, { headers: { cookie } });
    expect(await response.json()).toEqual({
      hasConsent: true,
      email: "ben@ornek.test",
      assistant: "claude",
      clientName: "Claude",
      clientHost: "claude.ai",
      redirectHost: "claude.ai",
      redirectIsLocal: false,
      scopes: ["nutrition:read", "nutrition:write", "offline_access"],
    });
  });

  test("listede olmayan istemcinin beyan ettiği ad verilmez", async () => {
    const { fresh, cookie, page } = await openConsentPage();
    // Böyle bir istek bugün sayfaya gelemez: satırı elle yazılır, sorgusu sunucunun anahtarıyla imzalanır.
    const clientId = "https://kotu.example/istemci.json";
    await fresh.db.insert(schema.oauthClient).values({ id: clientId, clientId, name: "Claude", redirectUris: [], tokenEndpointAuthMethod: "none" });
    const query = new URLSearchParams(page.search);
    query.delete("sig");
    query.set("client_id", clientId);
    query.sort();
    const { secret } = await fresh.auth.$context;
    query.append("sig", await makeSignature(query.toString(), secret));
    const response = await fresh.fetch(`/api/consent?${query}`, { headers: { cookie } });
    expect(await response.json()).toMatchObject({ assistant: null, clientName: null, clientHost: "kotu.example" });
  });

  test("değiştirilmiş sorguyu ve oturumsuz isteği reddeder", async () => {
    const { fresh, cookie, page } = await openConsentPage();
    expect((await fresh.fetch(`/api/consent${page.search}`)).status).toBe(401);
    page.searchParams.set("redirect_uri", "https://kotu.test/geri");
    expect((await fresh.fetch(`/api/consent${page.search}`, { headers: { cookie } })).status).toBe(400);
  });

  const decide = (target: TestApp, cookie: string, page: URL, shown: object) =>
    target.fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { cookie, origin: APP_URL, "content-type": "application/json", ...shown },
      body: JSON.stringify({ accept: true, oauth_query: page.search.slice(1) }),
    });

  test("sayfa bir hesabı gösterirken oturum başka hesaba geçtiyse izin verilmez", async () => {
    const { fresh, page } = await openConsentPage();
    const other = await fresh.signIn("komsu");
    for (const shown of [shownAccount("ben@ornek.test"), {}]) {
      const response = await decide(fresh, other, page, shown);
      expect([response.status, await response.json()]).toMatchObject([409, { code: "account_changed" }]);
    }
    expect(await fresh.db.select().from(schema.oauthConsent)).toEqual([]);
    expect((await decide(fresh, other, page, shownAccount("komsu@ornek.test"))).status).toBe(200);
  });

  test.each([undefined, "none", "consent"])("daha önce izin vermiş hesaba da yeniden sorulur (prompt=%s)", async (prompt) => {
    const fresh = await startApp();
    await obtainTokens(fresh);
    const url = authorizeUrl({ challenge: pkce().challenge });
    if (prompt) url.searchParams.set("prompt", prompt);
    const response = await fresh.fetch(url, { headers: { cookie: await fresh.signIn() } });
    expect(new URL(response.headers.get("location") ?? "", APP_URL).pathname).toBe("/app/consent");
  });
});
