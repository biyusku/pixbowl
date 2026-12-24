/** Veri indirme bir veritabanı bağlantısını ve belleği uzun tutar: aynı anda kaç tane süreceği sınırlıdır. */
import { type AddressInfo, connect } from "node:net";
import { serve } from "@hono/node-server";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { createEntries } from "../src/server/services/entries.ts";
import { startApp, type TestApp } from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { freeEntry } from "./services/helpers.ts";

beforeEach(() => void vi.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

const OWN = "Dosyan hazırlanıyor ya da iniyor. O bitince yeniden dene.";
const FULL = "Şu anda başkaları dosyasını indiriyor. 15 saniye sonra yeniden dene.";

/** Kayıtları okuyan her sorguyu bekletir: indirme, hazırlanmanın ortasında durur. */
async function holdEntries(app: TestApp) {
  const client = await app.db.$client.connect();
  await client.query("begin; lock table entries in access exclusive mode");
  let held = true;
  const release = async () => {
    if (!held) return;
    held = false;
    await client.query("rollback");
    client.release();
  };
  onTestFinished(release);
  return release;
}
const waitingFor = async (app: TestApp, count: number) =>
  vi.waitFor(async () => {
    const { rows } = await app.db.$client.query("select count(*)::int as n from pg_locks where not granted and relation = 'entries'::regclass");
    expect(rows).toEqual([{ n: count }]);
  });

test("birlikte gelen indirmeler havuzu doldurmaz: kişi başına bir, sunucuda iki sürer; fazlası 429 alır, site çalışır", async () => {
  // Biri kilidi tutar, biri siteye kalır.
  const app = await startApp({ connections: 4 });
  const [ayla, bora, cem] = [await startSite(app, "ayla"), await startSite(app, "bora"), await startSite(app, "cem")];
  const release = await holdEntries(app);
  const first = ayla.call("GET", "/api/export");
  await waitingFor(app, 1);
  for (let index = 0; index < 10; index++) {
    const again = await ayla.call("GET", "/api/export");
    expect([again.status, again.headers.get("retry-after"), again.data]).toEqual([429, "15", { code: "download_running", message: OWN }]);
  }
  const second = bora.call("GET", "/api/export");
  await waitingFor(app, 2);
  const third = await cem.call("GET", "/api/export");
  expect([third.status, third.headers.get("retry-after"), third.data]).toEqual([429, "15", { code: "download_running", message: FULL }]);
  expect((await cem.call("GET", "/api/profile")).status).toBe(200);

  await release();
  expect([(await first).status, (await second).status]).toEqual([200, 200]);
  // Yer açıldı; sırada geri çevrilenler saatlik haktan düşmedi.
  expect([(await cem.call("GET", "/api/export")).status, (await ayla.call("GET", "/api/export")).status]).toEqual([200, 200]);
});

test("hazırlanırken kopan bağlantı okumayı durdurur, yerini geri verir", async () => {
  const app = await startApp({ connections: 4 });
  const { me, cookie, call } = await startSite(app);
  await createEntries(me, { actor: "manual" }, { entries: [freeEntry()] });
  const release = await holdEntries(app);
  const gone = new AbortController();
  const lost = app.fetch("/api/export", { headers: { cookie }, signal: gone.signal });
  await waitingFor(app, 1);
  gone.abort();
  await release();
  expect((await lost).status).toBe(503);
  expect((await call("GET", "/api/export")).data.entries).toHaveLength(1);
});

test("hazırlanırken çıkan hata yerini geri verir: aynı kişi hemen yeniden indirebilir", async () => {
  const app = await startApp();
  const { call } = await startSite(app);
  vi.spyOn(console, "error").mockImplementation(() => {});
  await app.db.$client.query("alter table entries rename to entries_gizli");
  expect((await call("GET", "/api/export")).status).toBe(500);
  await app.db.$client.query("alter table entries_gizli rename to entries");
  expect((await call("GET", "/api/export")).status).toBe(200);
});

test("inerken bırakılan, sonuna kadar okunan ya da yalnızca başlığı istenen dosya yerini geri verir; okunmayanınki süre dolunca açılır", async () => {
  const app = await startApp();
  const { cookie } = await startSite(app);
  const ask = (method = "GET") => app.fetch("/api/export", { method, headers: { cookie } });
  const timeout = vi.spyOn(AbortSignal, "timeout");

  const left = await ask();
  expect((await ask()).status).toBe(429);
  await left.body?.cancel();

  const head = await ask("HEAD");
  expect([head.status, Number(head.headers.get("content-length")) > 1000]).toEqual([200, true]);

  const whole = await ask();
  expect(Number(whole.headers.get("content-length"))).toBe((await whole.arrayBuffer()).byteLength);

  const late = new AbortController();
  timeout.mockReturnValue(late.signal);
  const unread = await ask();
  expect([unread.status, timeout.mock.lastCall]).toEqual([200, [120_000]]);
  expect((await ask()).status).toBe(429);
  late.abort(new Error("süre doldu"));
  // Kesilen dosya tamammış gibi bitmez.
  await expect(unread.text()).rejects.toThrow("süre doldu");
  timeout.mockRestore();
  expect((await ask()).status).toBe(200);
});

test("gerçek bağlantı: dosyayı almadan kapanan soket yerini geri verir", async () => {
  const app = await startApp({ connections: 4 });
  const { cookie, call } = await startSite(app);
  const server = serve({ fetch: app.app.fetch, port: 0 });
  onTestFinished(() => void server.close());
  await vi.waitFor(() => expect(server.address()).not.toBeNull());
  const release = await holdEntries(app);
  const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
  socket.write(`GET /api/export HTTP/1.1\r\nHost: beslenme.test\r\nCookie: ${cookie}\r\n\r\n`);
  await waitingFor(app, 1);
  expect((await call("GET", "/api/export")).status).toBe(429);
  socket.destroy();
  await release();
  await vi.waitFor(async () => expect((await call("GET", "/api/export")).status).toBe(200));
});
