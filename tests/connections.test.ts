/** Claude bağlantısı: son kullanım ve kesilince eldeki bütün belirteçlerin reddedilmesi. */
import { expect, test, vi } from "vitest";
import { useConnection } from "../src/server/auth/connections.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { updateProfile } from "../src/server/services/profile.ts";
import {
  approve, authorizeUrl, callMcp, callTool, CLAUDE_CLIENT, CLAUDE_CODE_CLIENT, MCP_URL, obtainTokens, pkce, requestToken, startApp, type TestApp,
} from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { freeEntry } from "./services/helpers.ts";

const refresh = (app: TestApp, token = "") => requestToken(app, { grant_type: "refresh_token", refresh_token: token, resource: MCP_URL });
const works = async (app: TestApp, token: string) => (await callTool(app, token, "get_meta")).status;

/** Bir hesap ve onun Claude'u. */
async function start(app: TestApp, userId: string) {
  const site = await startSite(app, userId);
  const tokens = await obtainTokens(app, { userId });
  const list = async () => (await site.call("GET", "/api/connections")).data.connections as { id: string; name: string; last_used: unknown; connected_since: string | null }[];
  const cut = async (name = "Claude") => {
    const connection = (await list()).find((item) => item.name === name);
    return site.call("DELETE", `/api/connections/${connection?.id}`);
  };
  return { ...site, tokens, access: tokens.access_token, list, cut };
}

/** Yetki kodunu alır; dönen fonksiyon onu belirtece çevirir. */
async function getCode(app: TestApp, cookie: string, client = CLAUDE_CLIENT) {
  const { verifier, challenge } = pkce();
  const returned = await approve(app, authorizeUrl({ challenge, client }), cookie);
  return () =>
    requestToken(app, {
      client_id: client.client_id,
      grant_type: "authorization_code",
      code: returned.searchParams.get("code") ?? "",
      redirect_uri: client.redirect_uris[0] ?? "",
      code_verifier: verifier,
      resource: MCP_URL,
    });
}

test("izin verilince bağlantı görünür, ilk istekle kullanılmış sayılır; son kullanım en çok beş dakikada bir yazılır", async () => {
  const app = await startApp();
  const { call, access, list } = await start(app, "ayla");
  expect(await list()).toEqual([{ id: expect.any(String), name: "Claude", connected_since: null, last_used: null }]);
  await works(app, access);
  expect((await call("GET", "/api/connections")).data).toMatchObject({
    today: "2026-12-19",
    connections: [{ last_used: { day: "2026-12-19", time: "15:00" } }],
  });

  // `xmin` satırın her yazılışında değişir.
  const written = async () => (await app.db.$client.query("select last_used_at, xmin::text from connections")).rows;
  const first = await written();
  vi.setSystemTime("2026-12-19T12:04:59Z");
  await works(app, access);
  expect(await written()).toEqual(first);
  vi.setSystemTime("2026-12-19T12:05:01Z");
  await works(app, access);
  expect((await list())[0]?.last_used).toEqual({ day: "2026-12-19", time: "15:05" });
});

test("yeniden izin verilen bağlantı, eski kullanımına bakılıp bağlanmış sayılmaz; ilk istek beklemeden yazılır", async () => {
  const app = await startApp();
  const { access, cookie, list } = await start(app, "ayla");
  await works(app, access);
  const [first] = await list();
  expect(first?.connected_since).toBe("2026-12-19T12:00:00.000Z");

  // Bir dakika sonra: son kullanım beş dakikadan yeni, izin ondan da yeni.
  vi.setSystemTime("2026-12-19T12:01:00Z");
  const exchange = await getCode(app, cookie);
  expect(await list()).toEqual([{ ...first, connected_since: null }]);
  const { body } = await exchange();
  expect(await works(app, String(body.access_token))).toBe(200);
  expect(await list()).toEqual([{ id: first?.id, name: "Claude", connected_since: "2026-12-19T12:01:00.000Z", last_used: { day: "2026-12-19", time: "15:01" } }]);

  // Belirtecin yenilenmesi yeni bir bağlantı değildir.
  vi.setSystemTime("2026-12-19T12:30:00Z");
  const renewed = await refresh(app, String(body.refresh_token));
  expect(await works(app, String(renewed.body.access_token))).toBe(200);
  expect((await list())[0]?.connected_since).toBe("2026-12-19T12:01:00.000Z");
});

test("son kullanım, geçmişteki gibi profilin saatiyle ve gün sınırıyla yazar", async () => {
  const app = await startApp();
  const { call, me, access } = await start(app, "ayla");
  await updateProfile(me, { actor: "manual" }, { time_zone: "Asia/Tokyo" });
  // Tokyo'da ertesi gün 02:10; gün 04:00'te değiştiği için hâlâ ayın 19'u.
  vi.setSystemTime("2026-12-19T17:10:00Z");
  const { access_token } = await obtainTokens(app, { userId: "ayla" });
  expect(await works(app, access_token)).toBe(200);
  expect((await call("GET", "/api/connections")).data).toMatchObject({
    today: "2026-12-19",
    connections: [{ last_used: { day: "2026-12-19", time: "02:10" } }],
  });
  expect(await works(app, access)).toBe(401);
});

test("bağlantı kesilince eldeki erişim, yenileme ve yetki kodu bir sonraki istekte reddedilir; komşu etkilenmez", async () => {
  const app = await startApp();
  const ayla = await start(app, "ayla");
  const bora = await start(app, "bora");
  await createEntries(ayla.me, { actor: "claude" }, { entries: [freeEntry()] });
  const exchange = await getCode(app, ayla.cookie);
  const neighborsExchange = await getCode(app, bora.cookie);
  for (const { access } of [ayla, bora]) expect(await works(app, access)).toBe(200);

  const { status, data } = await ayla.cut();
  expect([status, data]).toEqual([200, { disconnected: true }]);
  expect(await ayla.list()).toEqual([]);

  for (const message of [{ method: "tools/list" }, { method: "tools/call", params: { name: "get_profile", arguments: {} } }]) {
    const refused = await callMcp(app, ayla.access, message);
    expect(refused.status).toBe(401);
    // Claude bu başlıkla yeniden bağlanması gerektiğini anlar.
    expect(refused.headers.get("www-authenticate")).toMatch(/^Bearer .*resource_metadata=.*error="invalid_token"/);
  }
  expect((await refresh(app, ayla.tokens.refresh_token)).body).toMatchObject({ error: "invalid_grant" });
  expect((await exchange()).body).not.toHaveProperty("access_token");

  expect(await works(app, bora.access)).toBe(200);
  expect((await neighborsExchange()).body).toHaveProperty("access_token");
  expect((await refresh(app, bora.tokens.refresh_token)).status).toBe(200);
  expect(await bora.list()).toHaveLength(1);
  // Kayıtlar durur, site oturumu sürer.
  expect((await listEntries(ayla.me, {})).total).toBe(1);
  expect((await ayla.call("GET", "/api/meta")).status).toBe(200);
  expect((await ayla.call("DELETE", "/api/connections/olmayan")).status).toBe(404);
});

test("yeniden bağlanınca onay sorulur; önceki izinden kalan hiçbir belirteç yeni iznin altında dirilmez", async () => {
  const app = await startApp();
  const ayla = await start(app, "ayla");
  const bora = await start(app, "bora");
  const { rows } = await app.db.$client.query<Record<string, unknown>>("select * from oauth_refresh_token");
  for (const { cut } of [ayla, bora]) await cut();
  // Kesme sürerken biten bir yenileme, silmeden sonra bir satır yazmış olabilir.
  for (const left of rows) {
    const columns = Object.keys(left).filter((name) => left[name] !== null);
    await app.db.$client.query(
      `insert into oauth_refresh_token (${columns.join()}) values (${columns.map((_, index) => `$${index + 1}`).join()})`,
      columns.map((name) => left[name]),
    );
  }

  vi.setSystemTime("2026-12-19T12:10:00Z");
  const response = await app.fetch(authorizeUrl({ challenge: pkce().challenge }), { headers: { cookie: ayla.cookie }, redirect: "manual" });
  expect(new URL(response.headers.get("location") ?? "", MCP_URL).pathname).toBe("/app/consent");
  const again = await obtainTokens(app, { userId: "ayla" });
  expect(await works(app, again.access_token)).toBe(200);
  expect(await works(app, ayla.access)).toBe(401);
  expect((await refresh(app, ayla.tokens.refresh_token)).status).not.toBe(200);
  // Geçmeyen eski belirteç yenisini de düşürmez.
  expect((await refresh(app, again.refresh_token)).status).toBe(200);
  // İzin veren kişinin kalıntısı temizlenir, komşununkine dokunulmaz.
  expect((await app.db.$client.query("select id from oauth_refresh_token where user_id = 'bora'")).rows).toHaveLength(1);
});

test.each(["Claude", "Claude Code"])("Claude ve Claude Code ayrı bağlantılardır; biri kesilince öteki sürer: %s", async (cut) => {
  const app = await startApp();
  const ayla = await start(app, "ayla");
  vi.setSystemTime("2026-12-19T12:01:00Z");
  const { body } = await (await getCode(app, ayla.cookie, CLAUDE_CODE_CLIENT))();
  const apps = [
    { name: "Claude", access: ayla.access, refreshToken: ayla.tokens.refresh_token, client: CLAUDE_CLIENT },
    { name: "Claude Code", access: String(body.access_token), refreshToken: String(body.refresh_token), client: CLAUDE_CODE_CLIENT },
  ];
  for (const { access } of apps) expect(await works(app, access)).toBe(200);
  expect((await ayla.list()).map(({ name }) => name)).toEqual(["Claude", "Claude Code"]);
  const exchange = await getCode(app, ayla.cookie, apps.find(({ name }) => name !== cut)?.client);

  await ayla.cut(cut);
  expect((await ayla.list()).map(({ name }) => name)).toEqual([cut === "Claude" ? "Claude Code" : "Claude"]);
  expect((await exchange()).body).toHaveProperty("access_token");
  for (const { name, access, refreshToken, client } of apps) {
    expect(await works(app, access), name).toBe(name === cut ? 401 : 200);
    const renewed = await requestToken(app, { client_id: client.client_id, grant_type: "refresh_token", refresh_token: refreshToken ?? "", resource: MCP_URL });
    expect(renewed.status === 200, name).toBe(name !== cut);
  }
});

test("ne zaman kesildiği yazmayan belirteç geçmez", async () => {
  const app = await startApp();
  await start(app, "ayla");
  const use = (issuedAt: number) => useConnection(app.db, { userId: "ayla", clientId: CLAUDE_CLIENT.client_id, issuedAt });
  expect(await use(Date.now() / 1000)).toBe(true);
  expect(await use(Number.NaN)).toBe(false);
});

test("rızası eskimiş kişi de bağlantısını görür ve keser", async () => {
  const app = await startApp();
  const ayla = await start(app, "ayla");
  await app.db.$client.query("update consents set notice_version = '2025-01-01'");
  expect((await ayla.call("GET", "/api/meta")).status).toBe(403);
  expect(await works(app, ayla.access)).toBe(200);
  expect((await ayla.cut()).status).toBe(200);
  expect(await works(app, ayla.access)).toBe(401);
});

test("indirilen dosyada bağlanan uygulama ve son kullanımı yazar, belirteç yazmaz", async () => {
  const app = await startApp();
  const ayla = await start(app, "ayla");
  await works(app, ayla.access);
  const { data } = await ayla.call("GET", "/api/export");
  expect(data.connections).toEqual([{ name: "Claude", last_used_at: "2026-12-19T12:00:00.000Z" }]);
  expect(JSON.stringify(data)).not.toContain(ayla.tokens.refresh_token);
});
