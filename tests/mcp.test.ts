import {
  Client,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type OAuthTokens,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, test } from "vitest";
import * as z from "zod";
import { addTool } from "../src/server/mcp/tool.ts";
import { registerTools } from "../src/server/mcp/tools.ts";
import { approve, callMcp, callTool, CLAUDE_CLIENT, MCP_URL, obtainTokens, startApp, type TestApp } from "./helpers.ts";

/** claude.ai gibi davranan istemci: kendini CIMD ile tanıtır, keşfin tamamını resmî SDK'ya bırakır. */
class ClaudeLikeProvider implements OAuthClientProvider {
  readonly clientMetadataUrl = CLAUDE_CLIENT.client_id;
  readonly redirectUrl = CLAUDE_CLIENT.redirect_uris[0] ?? "";
  readonly clientMetadata = {
    client_name: "Claude",
    redirect_uris: CLAUDE_CLIENT.redirect_uris,
    // SDK, offline_access kapsamını yalnızca istemci yenileme desteklediğini bildirirse ekler.
    grant_types: ["authorization_code", "refresh_token"],
  };
  authorizationUrl?: URL;
  #client?: OAuthClientInformationMixed;
  #tokens?: OAuthTokens;
  #verifier = "";
  #discovery?: OAuthDiscoveryState;

  clientInformation() {
    return this.#client;
  }
  saveClientInformation(client: OAuthClientInformationMixed) {
    this.#client = client;
  }
  tokens() {
    return this.#tokens;
  }
  saveTokens(tokens: OAuthTokens) {
    this.#tokens = tokens;
  }
  saveDiscoveryState(state: OAuthDiscoveryState) {
    this.#discovery = state;
  }
  discoveryState() {
    return this.#discovery;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.#verifier = verifier;
  }
  codeVerifier() {
    return this.#verifier;
  }
}

describe("resmî MCP istemcisi", () => {
  // claude.ai'nin hangisini kullanacağı belli değil; iki protokol nesli de çalışmalı.
  test.each([
    ["2025 (initialize ile)", "legacy"],
    ["2026-07-28", "auto"],
  ] as const)("keşif, onay ve get_meta: %s", async (_name, mode) => {
    const app = await startApp();
    const authProvider = new ClaudeLikeProvider();
    const newTransport = () => new StreamableHTTPClientTransport(new URL(MCP_URL), { authProvider, fetch: app.fetch });
    const newClient = () => new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode } });

    const transport = newTransport();
    await expect(newClient().connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);

    const url = authProvider.authorizationUrl;
    if (!url) throw new Error("İstemci yetkilendirmeye yönlendirmedi");
    expect(url.searchParams.get("client_id")).toBe(CLAUDE_CLIENT.client_id);
    expect(url.searchParams.get("resource")).toBe(MCP_URL);
    expect(url.searchParams.get("scope")).toBe("nutrition:read nutrition:write offline_access");
    const callback = await approve(app, url, await app.signIn());
    await transport.finishAuth(callback.searchParams);
    expect(authProvider.tokens()?.refresh_token).toEqual(expect.any(String));

    const client = newClient();
    await client.connect(newTransport());
    expect(client.getNegotiatedProtocolVersion()).toMatch(mode === "auto" ? /^2026-07-28$/ : /^2025-/);

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["get_meta"]);
    expect(tools[0]?.annotations?.readOnlyHint).toBe(true);
    expect((await client.callTool({ name: "get_meta", arguments: {} })).structuredContent).toEqual({
      timeZone: "Europe/Istanbul",
      dayStart: "04:00",
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      schemaVersion: 1,
    });
    await client.close();
  });
});

describe("kapsam denetimi", () => {
  let app: TestApp;
  let writes = 0;
  beforeAll(async () => {
    // Parça 1'de yazma aracı yok; gerçek araçların eklendiği yoldan bir deneme aracı eklenir.
    app = await startApp({
      registerTools: (server) => {
        registerTools(server);
        addTool(server, "test_write", {
          scope: "nutrition:write",
          title: "Deneme",
          description: "Yalnızca testte vardır",
          input: z.object({}),
          output: z.object({ ok: z.boolean() }),
          run: () => {
            writes += 1;
            return { ok: true };
          },
        });
      },
    });
  });

  test("yalnızca okuma kapsamı taşıyan belirteç yazma aracını çalıştıramaz", async () => {
    const { access_token } = await obtainTokens(app, { scope: "nutrition:read" });
    expect((await callTool(app, access_token, "get_meta")).status).toBe(200);

    const denied = await callTool(app, access_token, "test_write");
    expect(denied.status).toBe(403);
    const challenge = denied.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain('scope="nutrition:write"');
    expect(challenge).toContain("resource_metadata=");
    expect(writes).toBe(0);
  });

  test("2026-07-28 protokolüyle de çalıştıramaz", async () => {
    const { access_token } = await obtainTokens(app, { scope: "nutrition:read" });
    const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
    const headers = { authorization: `Bearer ${access_token}` };
    await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { fetch: app.fetch, requestInit: { headers } }));
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    await expect(client.callTool({ name: "test_write", arguments: {} })).rejects.toThrow();
    expect(writes).toBe(0);
    await client.close();
  });

  test("toplu istek içine gizlenen yazma çağrısı da çalışmaz", async () => {
    const { access_token } = await obtainTokens(app, { scope: "nutrition:read" });
    const call = (id: number, name: string) => ({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: {} },
    });
    const response = await app.fetch(MCP_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${access_token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-03-26",
      },
      body: JSON.stringify([call(1, "get_meta"), call(2, "test_write")]),
    });
    await response.text();
    expect(writes).toBe(0);
  });

  test("yazma kapsamı olan belirteç çalıştırır", async () => {
    const { access_token } = await obtainTokens(app, { scope: "nutrition:read nutrition:write" });
    const response = await callTool(app, access_token, "test_write");
    expect(response.status).toBe(200);
    await response.text();
    expect(writes).toBe(1);
  });

  test("yalnızca yazma kapsamı okuma aracına yetmez", async () => {
    const { access_token } = await obtainTokens(app, { scope: "nutrition:write" });
    expect((await callTool(app, access_token, "get_meta")).status).toBe(403);
  });

  test("bozuk belirteç 401 alır", async () => {
    expect((await callMcp(app, "bozuk", { method: "tools/list" })).status).toBe(401);
  });
});
