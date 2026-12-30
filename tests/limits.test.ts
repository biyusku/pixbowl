/** İstek sınırları: kimin sayıldığı, aşınca ne döndüğü ve sürenin sonunda devam edildiği. */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLimiter, LIMITS, networkOf } from "../src/server/http/limits.ts";
import { APP_URL, authorizeUrl, callMcp, callTool, MCP_URL, obtainTokens, startApp, type TestApp } from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { freeEntry } from "./services/helpers.ts";
import { connect } from "./tools/helpers.ts";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-19T12:00:00Z") }));
afterEach(() => void vi.useRealTimers());
const pass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

describe("sayaç", () => {
  test("sınıra kadar geçirir, aşınca kalan süreyi söyler, süre dolunca yeniden sayar", () => {
    const take = createLimiter({ max: 3, seconds: 60 });
    expect([take("a"), take("a"), take("a")]).toEqual([0, 0, 0]);
    pass(20);
    expect(take("a")).toBe(40);
    pass(39.5);
    expect(take("a")).toBe(1);
    // Reddedilen istek süreyi uzatmaz.
    pass(0.5);
    expect(take("a")).toBe(0);
  });

  test("tek istekle gelen çok iş, iş sayısı kadar sayılır", () => {
    const take = createLimiter({ max: 5, seconds: 60 });
    expect([take("a", 5), take("a")]).toEqual([0, 60]);
    expect(take("b", 6)).toBe(60);
  });

  test("birinin sınırı ötekine dokunmaz", () => {
    const take = createLimiter({ max: 1, seconds: 60 });
    take("a");
    expect([take("a") > 0, take("b")]).toEqual([true, 0]);
  });
});

test("süresi dolan sayaçlar bellekten atılır", () => {
  const set = vi.spyOn(Map.prototype, "set");
  const take = createLimiter({ max: 1, seconds: 60 });
  for (let index = 0; index < 100; index++) take(`adres-${index}`);
  const windows = set.mock.contexts[set.mock.calls.findIndex(([key]) => key === "adres-0")] as Map<string, unknown>;
  set.mockRestore();
  expect(windows.size).toBe(100);
  pass(60);
  take("yeni");
  expect([...windows.keys()]).toEqual(["yeni"]);
});

describe("isteğin geldiği ağ", () => {
  async function network(address: string) {
    const response = await new Hono().get("/", (c) => c.text(networkOf(c))).request("/", { headers: { "x-real-ip": address } });
    return response.text();
  }

  test.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:db8:1:2"],
    ["2001:DB8:1:2::1", "2001:db8:1:2"],
    ["2001:0db8:0001:0002::", "2001:db8:1:2"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
  ])("%s", async (address, expected) => expect(await network(address)).toBe(expected));
});

describe("giriş uçları", () => {
  let app: TestApp;
  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    app = await startApp();
  });
  afterEach(() => void vi.restoreAllMocks());

  /** E-postası olmayan giriş isteği: parolaya bakılmaz, sınıra kadar 400 alır. */
  const signIn = (headers: Record<string, string>) =>
    app.fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { origin: APP_URL, "content-type": "application/json", ...headers },
      body: "{}",
    });
  const A = { "x-real-ip": "203.0.113.7" };
  const B = { "x-real-ip": "203.0.113.8" };
  async function exhaust(headers: Record<string, string>) {
    for (let index = 0; index < LIMITS.signIn.max; index++) await signIn(headers);
  }

  test("sınırı aşan adres 429, Retry-After ve ne yapacağını alır; başka adres etkilenmez, süre dolunca devam eder", async () => {
    await exhaust(A);
    pass(15);
    const refused = await signIn(A);
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "45"]);
    expect(await refused.json()).toEqual({ code: "too_many_requests", message: "Kısa sürede çok fazla istek geldi. 45 saniye sonra yeniden dene." });
    expect((await signIn(B)).status).toBe(400);
    pass(45);
    expect((await signIn(A)).status).toBe(400);
  });

  test.each(["sign-up/email", "change-password", "new-password", "new-password/link", "oauth2/consent"])("%s de aynı sınırdadır", async (path) => {
    const ask = async (headers: Record<string, string>) =>
      (await app.fetch(`/api/auth/${path}`, { method: "POST", headers: { origin: APP_URL, "content-type": "application/json", ...headers }, body: "{}" })).status;
    await exhaust(A);
    expect(await ask(A)).toBe(429);
    expect(await ask(B)).not.toBe(429);
  });

  test("istemcinin yazdığı X-Forwarded-For sınırı aşırtmaz", async () => {
    await exhaust(A);
    expect((await signIn({ ...A, "x-forwarded-for": "198.51.100.1" })).status).toBe(429);
  });

  test("sayfa olarak açılan istek giriş sayfasına döner", async () => {
    await exhaust(A);
    const headers = { ...A, accept: "text/html,application/xhtml+xml" };
    const response = await app.fetch(authorizeUrl({ challenge: "x" }), { headers, redirect: "manual" });
    expect([response.status, response.headers.get("location")]).toEqual([302, "/app/login?error=too_many_requests"]);
  });

  test("belirteç ucu girişle aynı sınırdan sayılmaz: claude.ai herkesin belirtecini aynı adresten yeniler", async () => {
    await exhaust(A);
    const token = () => app.fetch("/api/auth/oauth2/token", { method: "POST", headers: A, body: new URLSearchParams({ grant_type: "refresh_token" }) });
    expect((await token()).status).toBe(400);
    for (let index = 0; index < LIMITS.auth.max; index++) await token();
    expect((await token()).status).toBe(429);
    // Onay sayfasının verisi `/api/auth` altında değildir ama aynı sınırdadır.
    const consent = async (headers: Record<string, string>) => (await app.fetch("/api/consent", { headers })).status;
    expect([await consent(A), await consent(B)]).toEqual([429, 401]);
  });
});

describe("kullanıcının sınırı", () => {
  let app: TestApp;
  beforeEach(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    app = await startApp();
  });
  afterEach(() => void vi.restoreAllMocks());

  const message = "Kısa sürede çok fazla istek geldi. 60 saniye sonra yeniden dene.";
  /** Aynı kimlikle yinelenen yazma. */
  const entry = { body: { entries: [freeEntry()] }, key: "ayni-yazma" };

  test("site: aşan 429 ve ne yapacağını alır, ötekiler etkilenmez; aynı kimlikle sonra yinelenen yazma tek kayıttır", async () => {
    const ayla = await startSite(app, "ayla");
    const bora = await startSite(app, "bora");
    expect((await ayla.call("POST", "/api/entries", entry)).status).toBe(200);
    for (let index = 1; index < LIMITS.api.max; index++) await ayla.call("GET", "/api/account");
    const refused = await ayla.call("POST", "/api/entries", entry);
    expect([refused.status, refused.headers.get("retry-after"), refused.data]).toEqual([429, "60", { code: "too_many_requests", message }]);
    // Oturumunu yenilemek ya da başka cihazdan girmek sayacı sıfırlamaz: sayılan kullanıcıdır.
    expect((await (await startSite(app, "ayla")).call("GET", "/api/account", { headers: { "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2" } })).status).toBe(429);
    expect((await bora.call("GET", "/api/account")).status).toBe(200);
    // MCP ayrı sayılır.
    const { access_token } = await obtainTokens(app, { userId: "ayla" });
    expect((await callTool(app, access_token, "get_profile")).status).toBe(200);
    pass(60);
    expect((await ayla.call("POST", "/api/entries", entry)).status).toBe(200);
    expect((await ayla.call("GET", "/api/entries")).data.total).toBe(1);
  }, 20_000);

  test("MCP: aşan ne yapacağını okur; sonra aynı kimlikle yinelenen yazma tek kayıttır, ötekiler etkilenmez", async () => {
    const ayla = await connect(app, { userId: "ayla" });
    const bora = await connect(app, { userId: "bora" });
    const { access_token } = await obtainTokens(app, { userId: "ayla" });
    const write = { client_request_id: "ayni-yazma", entries: [freeEntry()] };
    expect((await ayla.call("log_entries", write)).isError).toBe(false);
    for (let index = 0; index < LIMITS.mcp.max; index++) await callMcp(app, access_token, { method: "ping" });
    const refused = await callTool(app, access_token, "get_profile");
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "60"]);
    const sentence = `${message} Yazma aracında aynı client_request_id kullanılırsa iki kez yazılmaz.`;
    expect(await refused.json()).toEqual({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: sentence } });
    // Resmî istemci de cümleyi yutmaz.
    await expect(ayla.call("log_entries", write)).rejects.toThrow(sentence);
    expect((await bora.call("get_profile")).isError).toBe(false);
    pass(60);
    expect((await ayla.call("log_entries", write)).isError).toBe(false);
    expect((await ayla.call("list_entries")).data.total).toBe(1);
  }, 20_000);

  test("MCP: tek isteğe doldurulan çağrılar da tek tek sayılır", async () => {
    const { access_token } = await obtainTokens(app);
    const batch = (count: number) =>
      app.fetch(MCP_URL, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${access_token}` },
        body: JSON.stringify(Array.from({ length: count }, (_, id) => ({ jsonrpc: "2.0", id, method: "ping" }))),
      });
    for (let sent = 0; sent < LIMITS.mcp.max; sent += 100) expect((await batch(100)).status).toBe(200);
    expect((await batch(1)).status).toBe(429);
    pass(60);
    expect((await batch(LIMITS.mcp.max + 1)).status).toBe(429);
  });

  test("veri indirme ayrıca ve daha sıkı sınırlıdır; site çalışmayı sürdürür", async () => {
    const { call } = await startSite(app);
    for (let index = 0; index < LIMITS.download.max; index++) expect((await call("GET", "/api/export")).status).toBe(200);
    const refused = await call("GET", "/api/export");
    expect([refused.status, refused.headers.get("retry-after")]).toEqual([429, "3600"]);
    expect(refused.data.message).toBe("Kısa sürede çok fazla istek geldi. 60 dakika sonra yeniden dene.");
    expect((await call("GET", "/api/profile")).status).toBe(200);
    expect((await (await startSite(app, "bora")).call("GET", "/api/export")).status).toBe(200);
    pass(3600);
    expect((await call("GET", "/api/export")).status).toBe(200);
  });
});
