import { expect, test, vi } from "vitest";
import { APP_URL, startApp } from "../helpers.ts";
import { startSite } from "./helpers.ts";

/** Uç eklenince buraya da eklenir; hepsi aynı denetimden geçer. */
const ENDPOINTS: [method: string, path: string][] = [
  ["GET", "/api/start"],
  ["POST", "/api/start/consent"],
  ["POST", "/api/start/step"],
  ["GET", "/api/account"],
  ["DELETE", "/api/account"],
  ["GET", "/api/export"],
  ["GET", "/api/connections"],
  ["DELETE", "/api/connections/1"],
  ["GET", "/api/meta"],
  ["GET", "/api/summary"],
  ["GET", "/api/series"],
  ["GET", "/api/entries"],
  ["POST", "/api/entries"],
  ["PATCH", "/api/entries/1"],
  ["DELETE", "/api/entries/1"],
  ["POST", "/api/entries/1/restore"],
  ["POST", "/api/water"],
  ["DELETE", "/api/water/1"],
  ["POST", "/api/water/1/restore"],
  ["GET", "/api/foods"],
  ["DELETE", "/api/foods/1"],
  ["POST", "/api/foods/1/restore"],
  ["GET", "/api/targets"],
  ["PUT", "/api/targets"],
  ["GET", "/api/targets/energy/history"],
  ["GET", "/api/profile"],
  ["PATCH", "/api/profile"],
  ["GET", "/api/changes"],
];

test.each([...ENDPOINTS, ["GET", "/api/olmayan"], ["POST", "/api/olmayan"]])("oturumsuz %s %s 401 alır, veri dönmez", async (method, path) => {
  const app = await startApp();
  for (const cookie of [undefined, "__Secure-better-auth.session_token=uydurma.imza"]) {
    const response = await app.fetch(path, { method, headers: { origin: APP_URL, ...(cookie && { cookie }) } });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: "unauthorized", message: "Oturum açılmalı." });
  }
});

test("oturumla sistem bilgisi ve sunucunun saati gelir, yanıt önbelleğe alınmaz", async () => {
  const { call } = await startSite();
  const { status, data, headers } = await call("GET", "/api/meta");
  expect(status).toBe(200);
  expect(data).toMatchObject({ today: "2026-12-19", now: "2026-12-19T12:00:00.000Z", time_zone: "Europe/Istanbul" });
  expect(data.nutrients).toHaveLength(24);
  expect(headers.get("cache-control")).toBe("no-store");
  expect((await call("GET", "/api/olmayan")).status).toBe(404);
});

test("gece 03:30'da bugün, önceki gündür", async () => {
  vi.setSystemTime("2026-12-19T00:30:00Z");
  const { call } = await startSite();
  expect((await call("GET", "/api/meta")).data.today).toBe("2026-12-18");
});

test("süresi uzayan oturumun çerezi de tazelenir", async () => {
  const { call } = await startSite();
  expect((await call("GET", "/api/meta")).headers.getSetCookie()).toEqual([]);
  vi.setSystemTime("2026-12-21T12:00:00Z");
  const { status, headers } = await call("GET", "/api/meta");
  expect(status).toBe(200);
  expect(headers.getSetCookie().join()).toMatch(/session_token=.*Max-Age=604800.*HttpOnly/);
  vi.setSystemTime("2026-12-29T12:00:00Z");
  expect((await call("GET", "/api/meta")).status).toBe(401);
});

test("oturum açık olsa da başka kökenden gelen yazma reddedilir", async () => {
  const { app, cookie, call } = await startSite();
  const post = (headers: Record<string, string>) =>
    app.fetch("/api/olmayan", { method: "POST", headers: { cookie, ...headers }, body: "{}" });
  for (const headers of [
    { origin: "https://kotu.example" },
    { origin: "https://kotu.example", "content-type": "application/json" },
    { origin: "https://kotu.example", "sec-fetch-site": "same-origin" },
    { origin: "https://alt.beslenme.test" },
    { origin: "http://beslenme.test" },
    { origin: `${APP_URL}.kotu.example` },
    { origin: "null" },
    {},
  ]) {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "forbidden_origin", message: "İstek bu siteden gelmeli." });
  }
  expect((await call("POST", "/api/olmayan")).status).toBe(404);
});

test.each(ENDPOINTS.filter(([method]) => method !== "GET"))("%s %s başka kökeni reddeder", async (method, path) => {
  const { call } = await startSite();
  const { status, data } = await call(method, path, { body: {}, key: "koken-denemesi", headers: { origin: "https://kotu.example" } });
  expect([status, data.code]).toEqual([403, "forbidden_origin"]);
});

test("içerik güvenliği politikası dar kalır: yalnızca sitenin kendisi, görselde data:, çerçeve yok", async () => {
  const app = await startApp();
  for (const path of ["/health", "/api/meta"]) {
    const response = await app.fetch(path);
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  }
});
