/** Rızası olmayan hesap hiçbir uçtan ve araçtan kişisel veri okuyamaz, yazamaz. Uçlar ve araçlar listelerinden okunur: yenisi kendiliğinden denenir. */
import { expect, test, vi } from "vitest";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { giveConsent } from "../src/server/services/consents.ts";
import { createFood } from "../src/server/services/foods.ts";
import { lastBirthYear } from "../src/server/services/profile.ts";
import { contentsOf, givePassword, ME, PASSWORD } from "./database.ts";
import { authorizeUrl, pkce, startApp } from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { PUMPKIN_SEEDS } from "./services/helpers.ts";
import { CONSENT } from "./settled.ts";
import { EXAMPLES, WRITE_TOOLS } from "./tools/examples.ts";
import { connect } from "./tools/helpers.ts";

type Text = "notice_version" | "consent_version";
/** Rızanın geçmediği üç hal: hiç verilmemiş; aydınlatma metni ya da beyanın kendisi sonradan değişmiş. */
const WITHOUT: { old?: Text }[] = [{}, { old: "notice_version" }, { old: "consent_version" }];

/** Verisi olan ama rızası (artık) olmayan kullanıcı. `old`: o metnin eski sürümüne rıza vermiş. */
async function start({ old }: { old?: Text } = {}) {
  const app = await startApp();
  const site = await startSite(app);
  const { client, call: callTool } = await connect(app);
  await createFood(site.me, { actor: "claude" }, PUMPKIN_SEEDS);
  await site.call("PATCH", "/api/profile", { body: { weight_kg: 71.3 }, key: "kilo" });
  await app.db.$client.query(old ? `update consents set ${old} = '2025-01-01'` : "delete from consents");
  return { ...site, client, callTool };
}

/** Rızadan önce de açık olanlar. Buraya eklenen uç, kişisel veri verse de kimseden rıza istemez. */
const FREE = ["GET /api/start", "POST /api/start/consent", "GET /api/account", "DELETE /api/account", "GET /api/export", "GET /api/connections", "DELETE /api/connections/:id"];

test.each(WITHOUT)("rızasız hesaba açık olanlar dışında her uç kapalıdır, hiçbir şey yazılmaz: %j", async ({ old }) => {
  const { app, call } = await start({ old });
  const routes = app.app.routes
    .filter(({ method, path }) => method !== "ALL" && path.startsWith("/api/") && !path.startsWith("/api/auth/") && path !== "/api/consent")
    .map(({ method, path }) => `${method} ${path}`);
  expect(routes).toEqual(expect.arrayContaining(FREE));
  const before = await contentsOf(app.db);
  const closed = routes.filter((route) => !FREE.includes(route));
  expect(closed.length).toBeGreaterThan(12);
  for (const route of closed) {
    const [method = "", path = ""] = route.split(" ");
    const { status, data } = await call(method, path.replace(":id", "1").replace(":nutrient_key", "iron"), { key: route, ...(method !== "GET" && method !== "DELETE" && { body: { weight_kg: 1 } }) });
    expect([status, data], route).toEqual([403, { code: "consent_required", message: "Önce verinin işlenmesine izin vermelisin." }]);
  }
  expect(await contentsOf(app.db)).toEqual(before);
});

test.each(WITHOUT)("rızasız hesapta her araç, kişiye siteyi açmasını söyler; çalışmaz ve yazmaz: %j", async ({ old }) => {
  const { app, client, callTool, me } = await start({ old });
  const before = await contentsOf(app.db);
  const { tools } = await client.listTools();
  const examples = new Map(EXAMPLES);
  for (const { name } of tools) {
    const args = { ...(WRITE_TOOLS.includes(name) && { client_request_id: name }), ...examples.get(name) };
    const { isError, text, data } = await callTool(name, args);
    expect([isError, data.code, text], name).toEqual([true, "consent_required", expect.stringContaining("https://beslenme.test")]);
    expect(text, name).not.toContain("71");
  }
  expect(await contentsOf(app.db)).toEqual(before);

  // İzin verince aynı bağlantı çalışır.
  await giveConsent(me, CONSENT);
  expect((await callTool("get_profile")).data.profile.weight_kg).toBe(71.3);
});

test("rızasız hesap verisini indirebilir, hesabını silebilir; rıza kaydı da gider", async () => {
  const { call, app } = await start({ old: "notice_version" });
  const file = await call("GET", "/api/export");
  expect(file.data).toMatchObject({ profile: { weight_kg: 71.3 }, consents: [{ notice_version: "2025-01-01" }] });
  await givePassword({ db: app.db, userId: ME });
  expect((await call("DELETE", "/api/account", { headers: shownAccount("ben@ornek.test"), body: { password: PASSWORD } })).status).toBe(200);
  expect((await contentsOf(app.db)).consents).toEqual([]);
});

test("rıza yürürlükteki metinlere, zamanıyla yazılır; ikinci kez verilen ilk zamanını korur", async () => {
  const { call, app } = await start();
  expect((await call("GET", "/api/start")).data).toEqual({ consent: "none", step: "done" });
  const given = await call("POST", "/api/start/consent", { body: CONSENT });
  expect([given.status, given.data]).toEqual([200, { consent: "given", step: "done" }]);
  vi.setSystemTime("2026-12-20T12:00:00Z");
  await call("POST", "/api/start/consent", { body: CONSENT });
  const { rows } = await app.db.$client.query("select * from consents");
  expect(rows).toEqual([{ user_id: ME, consent_version: CONSENT.consent_version, notice_version: CONSENT.notice_version, given_at: expect.anything() }]);
  expect(new Date(rows[0].given_at).toISOString()).toBe("2026-12-19T12:00:00.000Z");
  expect((await call("GET", "/api/meta")).status).toBe(200);
});

test.each(["notice_version", "consent_version"] as const)("metin değişince rıza yeniden istenir, eski kaydı durur: %s", async (old) => {
  const { call, app } = await start({ old });
  expect((await call("GET", "/api/start")).data).toEqual({ consent: "outdated", step: "done" });
  await call("POST", "/api/start/consent", { body: CONSENT });
  expect((await call("GET", "/api/start")).data).toEqual({ consent: "given", step: "done" });
  const { rows } = await app.db.$client.query(`select ${old} as version from consents order by 1`);
  expect(rows.map(({ version }) => version)).toEqual(["2025-01-01", CONSENT[old]]);
});

test.each([
  ["kutulardan biri boş", { ...CONSENT, health_data: false }, 400],
  ["yaş kutusu boş", { ...CONSENT, adult: false }, 400],
  ["yaş beyanı yok", { ...CONSENT, adult: undefined }, 400],
  ["görülen metin eskimiş", { ...CONSENT, notice_version: "2025-01-01" }, 409],
  ["görülen beyan eskimiş", { ...CONSENT, consent_version: "2025-01-01" }, 409],
  ["boş gövde", {}, 400],
])("rıza yazılmaz: %s", async (_, body, status) => {
  const { call } = await start();
  expect((await call("POST", "/api/start/consent", { body })).status).toBe(status);
  expect((await call("GET", "/api/start")).data).toEqual({ consent: "none", step: "done" });
});

test("bir kişinin rızası ötekine geçmez", async () => {
  const { app } = await start();
  const neighbor = await startSite(app, "komsu");
  expect((await neighbor.call("GET", "/api/start")).data).toEqual({ consent: "given", step: "done" });
  const { call } = await startSite(app);
  await app.db.$client.query("delete from consents where user_id = 'ben'");
  expect((await call("GET", "/api/meta")).status).toBe(403);
  expect((await neighbor.call("GET", "/api/meta")).status).toBe(200);
});

test("Claude'u onaylama sayfası, hesabın önce rıza vermesi gerektiğini bilir", async () => {
  const { app, cookie } = await start();
  const asked = async () => {
    const { headers } = await app.fetch(authorizeUrl({ challenge: pkce().challenge }), { headers: { cookie }, redirect: "manual" });
    const { search } = new URL(headers.get("location") ?? "", "https://beslenme.test");
    return (await (await app.fetch(`/api/consent${search}`, { headers: { cookie } })).json()) as { hasConsent: boolean };
  };
  expect((await asked()).hasConsent).toBe(false);
  await giveConsent({ db: app.db, userId: ME }, CONSENT);
  expect((await asked()).hasConsent).toBe(true);
});

test("18 yaşından küçük olduğu kesin olan doğum yılı siteden de Claude'dan da alınmaz; 18'ini bu yıl dolduran alınır", async () => {
  const app = await startApp();
  const { call } = await startSite(app);
  const { call: callTool } = await connect(app);
  // Saat 19 Aralık 2026: 2008 doğumlu 18 olmuş olabilir, 2009 doğumlu olamaz.
  expect((await call("PATCH", "/api/profile", { body: { birth_year: 2008 }, key: "a" })).status).toBe(200);
  expect(await callTool("update_profile", { birth_year: 2008, client_request_id: "b" })).toMatchObject({ data: { profile: { birth_year: 2008 } } });
  const site = await call("PATCH", "/api/profile", { body: { birth_year: 2009 }, key: "c" });
  expect(site.status).toBe(400);
  expect(JSON.stringify(site.data)).toContain("18 yaşından büyükler");
  const claude = await callTool("update_profile", { birth_year: 2009, client_request_id: "d" });
  expect(claude.isError).toBe(true);
  expect(claude.text).toContain("18 yaşından büyükler");
  expect((await call("GET", "/api/profile")).data.profile.birth_year).toBe(2008);

  // Yeni yıla ilk giren saat diliminde (UTC+14) 2009 doğumlu 18 olabilir.
  expect([lastBirthYear(new Date("2026-12-31T09:59:59Z")), lastBirthYear(new Date("2026-12-31T10:00:00Z"))]).toEqual([2008, 2009]);
});
