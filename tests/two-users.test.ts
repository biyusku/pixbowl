/** İki gerçek kullanıcı aynı sunucuda: eş istek kimliği, karışık istekler, geçersiz sahip ve hesabın silinmesi. */
import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { entries } from "../src/server/db/nutrition-schema.ts";
import type { UserDb } from "../src/server/db/user.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { listChanges } from "../src/server/services/history.ts";
import { getProfile, updateProfile } from "../src/server/services/profile.ts";
import { getSummary } from "../src/server/services/summary.ts";
import { logWater } from "../src/server/services/water.ts";
import { addUser, contentsOf, givePassword, openTestUser, PASSWORD } from "./database.ts";
import { APP_URL, approve, authorizeUrl, callMcp, callTool, CLAUDE_CLIENT, MCP_URL, obtainTokens, pkce, requestToken, startApp, type TestApp } from "./helpers.ts";
import { startSite } from "./http/helpers.ts";
import { addConnection, rowsOf, SHARED } from "./neighbor.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./services/helpers.ts";
import { connect } from "./tools/helpers.ts";
import { saveFood } from "./foods.ts";

const claude = (client_request_id?: string) => ({ actor: "claude" as const, client_request_id });

test("sahibi belli olmayan tek tablo ortak besin listesidir", () => {
  // Yeni bir tablo ne `user_id` taşıyor ne de taşıyan bir tabloya bağlıysa ayrım testleri onu göremez.
  expect(SHARED).toEqual(["nutrients"]);
});

test("iki kullanıcının aynı kimlikli, farklı içerikli istekleri çakışmaz; yinelenince herkes kendi yanıtını alır", async () => {
  const ayla = await openTestUser({ max: 4 });
  const bora = await addUser(ayla.db, "bora");
  const add = (me: UserDb, name: string) => createEntries(me, claude("istek-1"), { entries: [freeEntry({ name })] });
  const [first, second] = await Promise.all([add(ayla, "Ayla'nın çorbası"), add(bora, "Bora'nın pilavı")]);
  expect(first.entries[0]?.name).toBe("Ayla'nın çorbası");
  expect(second.entries[0]?.name).toBe("Bora'nın pilavı");
  expect(await add(ayla, "Ayla'nın çorbası")).toEqual(first);
  expect(await add(bora, "Bora'nın pilavı")).toEqual(second);
  for (const [me, response] of [[ayla, first], [bora, second]] as const) {
    expect((await listEntries(me)).entries.map(({ id }) => id)).toEqual([response.entries[0]?.id]);
    expect((await listChanges(me)).changes).toHaveLength(1);
  }
});

test("başkasının yiyeceğine bağlı kaydı servis atlansa da veritabanı reddeder", async () => {
  const ayla = await openTestUser();
  const bora = await addUser(ayla.db, "bora");
  const { food } = await saveFood(bora, claude(), PUMPKIN_SEEDS);
  await expect(createEntries(ayla, claude(), { entries: [libraryEntry({ food_id: food.id })] })).rejects.toThrow(/food_id/);
  await createEntries(bora, claude(), { entries: [libraryEntry({ food_id: food.id })] });
  const [row] = await ayla.db.select().from(entries);
  const { id: _id, ...copy } = row!;
  const cause = await ayla.db.insert(entries).values({ ...copy, user_id: ayla.userId }).catch((error: Error) => error.cause);
  expect(cause).toMatchObject({ code: "23503", constraint: "entries_own_food" });
  await expect(ayla.db.update(entries).set({ user_id: ayla.userId }).where(eq(entries.id, row!.id))).rejects.toThrow();
  expect((await listEntries(ayla)).total).toBe(0);
});

test("siteden ve MCP'den aynı anda gelen karışık istekler birbirine karışmaz", async () => {
  const app = await startApp({ connections: 4 });
  type Person = { userId: string; site: Awaited<ReturnType<typeof startSite>>; tools: Awaited<ReturnType<typeof connect>> };
  const people: Person[] = [];
  for (const userId of ["ayla", "bora", "cem"]) {
    people.push({ userId, site: await startSite(app, userId), tools: await connect(app, { userId }) });
  }
  const ROUNDS = 8;
  /** Herkes aynı kimlikleri kullanır; adında ve kalorisinde kimin olduğu yazar. */
  const jobs = Array.from({ length: ROUNDS }, (_, round) =>
    people.flatMap(({ userId, site, tools }, person) => {
      const entry = (from: string) => freeEntry({ name: `${userId} ${from} ${round}`, nutrients: { energy: 10 ** person } });
      const others = people.map((one) => one.userId).filter((id) => id !== userId);
      const check = (response: unknown) => {
        const text = JSON.stringify(response);
        for (const other of others) expect(text).not.toContain(other);
      };
      return [
        async () => {
          const { status, data } = await site.call("POST", "/api/entries", { body: { entries: [entry("site")] }, key: `site-${round}` });
          expect([status, data.entries[0].name]).toEqual([200, `${userId} site ${round}`]);
          check(data);
        },
        async () => {
          const { isError, data } = await tools.call("log_entries", { entries: [entry("claude")], client_request_id: `mcp-${round}` });
          expect([isError, data.entries[0].name]).toEqual([false, `${userId} claude ${round}`]);
          check(data);
        },
        async () => check((await site.call("GET", "/api/entries")).data),
        async () => check((await tools.call("list_entries", {})).data),
        async () => check((await site.call("GET", "/api/changes")).data),
        async () => {
          const { data } = await tools.call("get_summary", { date: "2026-12-19", nutrient_keys: ["energy"] });
          // Yalnızca kendi kayıtlarının toplamı: kendi basamağının dışına taşmaz.
          const total = (data.nutrients[0]?.total ?? 0) / 10 ** person;
          expect(total).toBe(data.entry_count);
        },
      ];
    }),
  ).flat();
  await Promise.all(jobs.map((job) => job()));

  for (const [person, { userId, site }] of people.entries()) {
    const { entries, total } = await listEntries(site.me, { limit: 200 });
    expect(total).toBe(2 * ROUNDS);
    expect(entries.every(({ name }) => name.startsWith(`${userId} `))).toBe(true);
    const { nutrients, entry_count } = await getSummary(site.me, { date: "2026-12-19", nutrient_keys: ["energy"] });
    expect([nutrients[0]?.total, entry_count]).toEqual([2 * ROUNDS * 10 ** person, 2 * ROUNDS]);
  }
}, 20_000);

/** Sunucunun kendi anahtarıyla imzalanmış geçerli belirteç; `sub` verilmezse hiç yazılmaz. */
async function signToken(app: TestApp, sub?: string) {
  const now = Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = {
    iss: `${APP_URL}/api/auth`, aud: MCP_URL, azp: CLAUDE_CLIENT.client_id, scope: "nutrition:read nutrition:write", iat: now, exp: now + 600,
    ...(sub !== undefined && { sub }),
  };
  return (await app.auth.api.signJWT({ body: { payload } })).token;
}

test("kullanıcısı yazmayan ya da olmayan belirteç 401 alır; hiçbir araç çalışmaz", async () => {
  const app = await startApp();
  await addConnection(await addUser(app.db, "ayla"), "ayla-izni", CLAUDE_CLIENT.client_id);
  expect((await callTool(app, await signToken(app, "ayla"), "get_profile")).status).toBe(200);

  const before = await contentsOf(app.db);
  for (const sub of [undefined, "", "olmayan", "AYLA", "ayla "]) {
    const token = await signToken(app, sub);
    for (const message of [
      { method: "tools/list" },
      { method: "tools/call", params: { name: "get_profile", arguments: {} } },
      { method: "tools/call", params: { name: "log_entries", arguments: { client_request_id: "x", entries: [freeEntry()] } } },
    ]) {
      const response = await callMcp(app, token, message);
      expect(response.status, String(sub)).toBe(401);
      expect(response.headers.get("www-authenticate")).toMatch(/^Bearer .*resource_metadata=.*error="invalid_token"/);
      expect(await response.text()).not.toContain("ayla");
    }
  }
  expect(await contentsOf(app.db)).toEqual(before);
});

/** Kimliğin geçtiği bütün satırlar, hesap tabloları dahil. */
async function tracesOf({ db }: Pick<UserDb, "db">, userId: string) {
  const { rows } = await db.$client.query<{ name: string }>("select quote_ident(tablename) as name from pg_tables where schemaname = 'public'");
  const traces: string[] = [];
  for (const { name } of rows) {
    const found = await db.$client.query("select 1 from (select t::text as row from " + name + " t) r where row like $1", [`%${userId}%`]);
    if (found.rowCount) traces.push(name);
  }
  return traces;
}

test("hesap silinince o kullanıcının hiçbir satırı kalmaz; ötekinin verisi, oturumu ve bağlantısı sürer", async () => {
  const app = await startApp();
  // İlk bağlanan silinecek kişidir: Claude'un istemci kaydı onun izni sırasında oluşur.
  const accounts = [];
  for (const userId of ["ayla-kimligi", "bora-kimligi"]) {
    const tokens = await obtainTokens(app, { userId });
    const site = await startSite(app, userId);
    await saveFood(site.me, claude("1"), PUMPKIN_SEEDS);
    const food_id = (await site.call("GET", "/api/foods")).data.foods[0].id as number;
    await createEntries(site.me, claude("2"), { entries: [libraryEntry({ food_id }), freeEntry()] });
    await updateProfile(site.me, claude("3"), { weight_kg: 70 });
    await logWater(site.me, claude("4"), { drinks: [{ amount_ml: 300 }] });
    accounts.push({ tokens, site });
  }
  const [ayla, bora] = accounts as [(typeof accounts)[number], (typeof accounts)[number]];
  expect((await tracesOf(app, ayla.site.me.userId)).length).toBeGreaterThan(8);
  const kept = await rowsOf(bora.site.me);
  expect(kept.water).toHaveLength(1);

  /** Claude'a verilmiş ama henüz belirtece çevrilmemiş yetki kodu. Dönen fonksiyon onu çevirir, durumu verir. */
  const startConnecting = async (cookie: string) => {
    const { verifier, challenge } = pkce();
    const code = (await approve(app, authorizeUrl({ challenge }), cookie)).searchParams.get("code") ?? "";
    const exchange = { grant_type: "authorization_code", code, redirect_uri: CLAUDE_CLIENT.redirect_uris[0] ?? "", code_verifier: verifier, resource: MCP_URL };
    return async () => (await requestToken(app, exchange)).status;
  };
  const phone = await startSite(app, ayla.site.me.userId);
  const finishAyla = await startConnecting(phone.cookie);
  const finishBora = await startConnecting(bora.site.cookie);
  expect(await tracesOf(app, ayla.site.me.userId)).toContain("verification");

  await givePassword(ayla.site.me);
  const deleted = await ayla.site.call("DELETE", "/api/account", { headers: shownAccount("ayla-kimligi@ornek.test"), body: { password: PASSWORD } });
  expect([deleted.status, deleted.data]).toEqual([200, { deleted: true }]);
  // Tarayıcıda işe yaramaz bir oturum çerezi kalmaz.
  expect(deleted.headers.getSetCookie()).toEqual([expect.stringMatching(/^__Secure-better-auth\.session_token=; Max-Age=0; Path=\/; Secure$/)]);
  expect(await tracesOf(app, ayla.site.me.userId)).toEqual([]);
  expect(Object.values(await rowsOf(ayla.site.me)).flat()).toEqual([]);
  // Sahibi olmayan besin değeri de kalmadı: ikisi de tek yiyecek ve iki kayıt yazmıştı.
  const all = await contentsOf(app.db);
  expect(all.food_nutrients).toHaveLength(kept.food_nutrients!.length);
  expect(all.entry_nutrients).toHaveLength(kept.entry_nutrients!.length);

  expect((await ayla.site.call("GET", "/api/profile")).status).toBe(401);
  expect((await phone.call("GET", "/api/profile")).status).toBe(401);
  expect((await callTool(app, ayla.tokens.access_token, "get_profile")).status).toBe(401);
  const refresh = (token = "") => requestToken(app, { grant_type: "refresh_token", refresh_token: token, resource: MCP_URL });
  expect((await refresh(ayla.tokens.refresh_token)).status).toBeGreaterThanOrEqual(400);

  expect(await finishAyla()).toBeGreaterThanOrEqual(400);
  expect(await finishBora()).toBe(200);

  expect(await rowsOf(bora.site.me)).toEqual(kept);
  expect((await bora.site.call("GET", "/api/profile")).data.profile.weight_kg).toBe(70);
  expect((await callTool(app, bora.tokens.access_token, "get_profile")).status).toBe(200);
  expect((await refresh(bora.tokens.refresh_token)).status).toBe(200);
  // Silinen kişi yeniden gelirse boş başlar.
  const again = await addUser(app.db, ayla.site.me.userId);
  expect((await getProfile(again)).weight_kg).toBeNull();
  expect((await listEntries(again)).total).toBe(0);
});
