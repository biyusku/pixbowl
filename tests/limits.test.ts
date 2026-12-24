/** İstek sınırları: kimin sayıldığı, aşınca ne döndüğü ve sürenin sonunda devam edildiği. */
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLimiter, LIMITS, networkOf } from "../src/server/http/limits.ts";
import { APP_URL, authorizeUrl, startApp, type TestApp } from "./helpers.ts";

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

  test("birinin sınırı ötekine dokunmaz", () => {
    const take = createLimiter({ max: 1, seconds: 60 });
    take("a");
    expect([take("a") > 0, take("b")]).toEqual([true, 0]);
  });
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

  const signIn = (headers: Record<string, string>) =>
    app.fetch("/api/auth/sign-in/social", {
      method: "POST",
      headers: { origin: APP_URL, "content-type": "application/json", ...headers },
      body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/giris" }),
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
    expect((await signIn(B)).status).toBe(200);
    pass(45);
    expect((await signIn(A)).status).toBe(200);
  });

  test("istemcinin yazdığı X-Forwarded-For sınırı aşırtmaz", async () => {
    await exhaust(A);
    expect((await signIn({ ...A, "x-forwarded-for": "198.51.100.1" })).status).toBe(429);
  });

  test("sayfa olarak açılan istek giriş sayfasına döner", async () => {
    await exhaust(A);
    const headers = { ...A, accept: "text/html,application/xhtml+xml" };
    for (const url of [authorizeUrl({ challenge: "x" }), "/api/auth/callback/google?code=x&state=y"]) {
      const response = await app.fetch(url, { headers, redirect: "manual" });
      expect([response.status, response.headers.get("location")]).toEqual([302, "/giris?error=too_many_requests"]);
    }
  });

  test("belirteç ucu girişle aynı sınırdan sayılmaz: claude.ai herkesin belirtecini aynı adresten yeniler", async () => {
    await exhaust(A);
    const token = () => app.fetch("/api/auth/oauth2/token", { method: "POST", headers: A, body: new URLSearchParams({ grant_type: "refresh_token" }) });
    expect((await token()).status).toBe(400);
    for (let index = 0; index < LIMITS.auth.max; index++) await token();
    expect((await token()).status).toBe(429);
  });
});
