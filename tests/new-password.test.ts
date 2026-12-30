/** Parolasını unutan kişi: işletenin komutu, bağlantının ömrü ve yeni parolanın kapattıkları. */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { createPasswordCode, setNewPassword } from "../src/server/auth/new-password.ts";
import { LIMITS } from "../src/server/http/limits.ts";
import { CONTROLLER } from "./controller.ts";
import { APP_URL, callTool, obtainTokens, requestToken, startApp, type TestApp } from "./helpers.ts";
import { databaseUrl } from "./postgres.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ = "deniz@ornek.test";
const BORA = "bora@ornek.test";
const PASSWORD = "ıhlamur çayı 7";
const NEW = "yepyeni bir parola";
const DEAD = { status: 400, data: { code: "link_invalid" } };
const DAY = 24 * 60 * 60_000;

let app: TestApp;
let logged: string[];
let deniz: ReturnType<typeof openVisitor>;
beforeEach(async () => {
  logged = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
  onTestFinished(() => void vi.useRealTimers());
  onTestFinished(() => void vi.restoreAllMocks());
  app = await startApp({ connections: 3 });
  deniz = openVisitor(app);
  await deniz.signUp(DENIZ, PASSWORD);
});

const rows = async (query: string) => (await app.db.$client.query(query)).rows as Record<string, unknown>[];
const later = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });
const link = (code: unknown) => openVisitor(app).ask("/api/auth/new-password/link", { code });
const set = (code: unknown, new_password: unknown = NEW, visitor = openVisitor(app)) => visitor.ask("/api/auth/new-password", { code, new_password });
const codeFor = async (email = DENIZ) => (await createPasswordCode(app.db, email))!;
const enter = async (password: string, email = DENIZ) => (await openVisitor(app).enter(email, password)).status;

test("bağlantı hesabı söyler; yeni parola yazılır, kişi giriş yapmış olur, eski parola geçmez", async () => {
  const code = await codeFor();
  expect(await link(code)).toMatchObject({ status: 200, data: { email: DENIZ } });
  const visitor = openVisitor(app);
  const { status, data } = await set(code, NEW, visitor);
  expect([status, data]).toEqual([200, { url: null }]);
  expect((await visitor.session())?.user.email).toBe(DENIZ);
  expect([await enter(PASSWORD), await enter(NEW)]).toEqual([401, 200]);
});

test("bütün oturumlar ve Claude'un bağlantısı kapanır; başkasınınkiler sürer", async () => {
  const [laptop, bora] = [openVisitor(app), openVisitor(app)];
  await laptop.enter(DENIZ, PASSWORD);
  await bora.signUp(BORA, PASSWORD);
  const [mine, other] = [await obtainTokens(app, { cookie: deniz.cookie() }), await obtainTokens(app, { cookie: bora.cookie() })];
  expect((await callTool(app, mine.access_token, "get_profile")).status).toBe(200);
  // Kullanılmamış yetki kodu da kapanır: değeri kişinin kimliğini taşır.
  const [me] = await rows(`select id from "user" where email = '${DENIZ}'`);
  await app.db.$client.query("insert into verification (id, identifier, value, expires_at) values ('yetki', 'yetki', $1, now() + interval '1 hour')", [JSON.stringify({ userId: me!.id })]);

  // İmzasız erişim belirteci satır bırakır; Claude'unkiler imzalıdır ve izin gidince geçmez.
  await app.db.$client.query(
    `insert into oauth_access_token (id, token, client_id, user_id, scopes, created_at, expires_at) select 'e' || user_id, 'e' || user_id, client_id, user_id, scopes, now(), now() + interval '1 hour' from oauth_consent`,
  );

  const visitor = openVisitor(app);
  await set(await codeFor(), NEW, visitor);
  expect([await deniz.session(), await laptop.session()]).toEqual([null, null]);
  expect(await visitor.session()).not.toBeNull();
  expect((await callTool(app, mine.access_token, "get_profile")).status).toBe(401);
  expect((await requestToken(app, { grant_type: "refresh_token", refresh_token: mine.refresh_token ?? "" })).status).toBe(400);
  expect(await rows(`select id from verification where position('${String(me!.id)}' in value) > 0`)).toEqual([]);
  for (const table of ["oauth_consent", "oauth_access_token", "oauth_refresh_token"]) {
    expect(await rows(`select u.email from ${table} t join "user" u on u.id = t.user_id`), table).toEqual([{ email: BORA }]);
  }
  expect(await bora.session()).not.toBeNull();
  expect((await callTool(app, other.access_token, "get_profile")).status).toBe(200);
  expect(await enter(PASSWORD, BORA)).toBe(200);
});

describe("bağlantının ömrü", () => {
  test("bir kez geçer; aynı anda iki kez kullanılınca da", async () => {
    const code = await codeFor();
    const answers = await Promise.all([set(code), set(code, "bambaşka bir parola")]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect(await set(code, "üçüncü bir parola")).toMatchObject(DEAD);
    expect(await link(code)).toMatchObject(DEAD);
    expect(await enter("üçüncü bir parola")).toBe(401);
  });

  test("özet hesaplanırken kullanılmış, eskimiş ya da başkasının olan kod yazarken de geçmez", async () => {
    await openVisitor(app).signUp(BORA, PASSWORD);
    const [boras, denizs] = await rows('select id from "user" order by email');
    const write = (person: Record<string, unknown> | undefined, code: string, now = new Date()) => setNewPassword(app.db, { userId: person!.id as string, code, hash: "özet" }, now);
    const code = await codeFor();
    expect(await write(boras, code)).toBe(false);
    expect(await write(denizs, code, new Date(Date.now() + DAY + 1000))).toBe(false);
    expect([await enter(PASSWORD), await enter(PASSWORD, BORA)]).toEqual([200, 200]);
    expect(await write(denizs, code)).toBe(true);
    expect(await write(denizs, code)).toBe(false);
  });

  test("24 saat geçer", async () => {
    const [bora, code] = [openVisitor(app), await codeFor()];
    await bora.signUp(BORA, PASSWORD);
    const boras = await codeFor(BORA);
    later(DAY - 60_000);
    expect((await set(code)).status).toBe(200);
    later(120_000);
    expect(await link(boras)).toMatchObject(DEAD);
    expect(await set(boras)).toMatchObject(DEAD);
    expect(await enter(PASSWORD, BORA)).toBe(200);
  });

  test("yeni kod eskisini geçersiz kılar, başkasınınkine dokunmaz; aynı anda istenen iki koddan yalnızca biri geçer", async () => {
    await openVisitor(app).signUp(BORA, PASSWORD);
    const [boras, old] = [await codeFor(BORA), await codeFor()];
    // Biri hesabı kilitlemişken ikisi de başlar: kilide bakmayan iki kod yazardı.
    const holder = await app.db.$client.connect();
    const codes = async () => (await holder.query("select identifier from verification order by identifier")).rows;
    const before = await codes();
    await holder.query("begin");
    await holder.query("select user_id from profile for update");
    const asked = Promise.all([codeFor(), codeFor()]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await codes()).toEqual(before);
    await holder.query("commit");
    holder.release();
    const pair = await asked;
    expect(await set(old)).toMatchObject(DEAD);
    const alive = await Promise.all(pair.map(async (code) => (await link(code)).status));
    expect(alive.sort()).toEqual([200, 400]);
    expect((await link(boras)).status).toBe(200);
  });

  test("başkasının koduyla yalnızca onun parolası değişir; hesap silinince kodu da gider", async () => {
    const bora = openVisitor(app);
    await bora.signUp(BORA, PASSWORD);
    const code = await codeFor(BORA);
    // Oturumu açık olan Deniz, Bora'nın bağlantısını açar: Bora'nın hesabına girer, kendi parolası değişmez.
    await set(code, NEW, deniz);
    expect((await deniz.session())?.user.email).toBe(BORA);
    expect([await enter(PASSWORD), await enter(NEW), await enter(NEW, BORA)]).toEqual([200, 401, 200]);

    const last = await codeFor(BORA);
    expect((await deniz.visit("/api/account", { method: "DELETE", headers: { origin: APP_URL, "content-type": "application/json", "x-shown-account": encodeURIComponent(BORA) }, body: JSON.stringify({ password: NEW }) })).status).toBe(200);
    expect(await set(last)).toMatchObject(DEAD);
    expect(await rows("select id from verification")).toEqual([]);
  });

  test.each(["", "uydurma", randomBytes(32).toString("base64url"), null, { length: 43 }, ["a"]])("uydurma kod geçmez: %j", async (code) => {
    await codeFor();
    expect(await link(code)).toMatchObject(DEAD);
    expect(await set(code)).toMatchObject(DEAD);
    expect(await enter(PASSWORD)).toBe(200);
  });

  test("veritabanındaki satır kod yerine geçmez", async () => {
    const code = await codeFor();
    const [row] = await rows("select identifier, value from verification");
    expect(JSON.stringify(row)).not.toContain(code);
    const { identifier } = row as { identifier: string };
    for (const stolen of [identifier, identifier.split(":")[1]]) expect(await set(stolen)).toMatchObject(DEAD);
  });
});

test("kabul edilmeyen parola bağlantıyı harcamaz; kural burada da aynıdır", async () => {
  const code = await codeFor();
  for (const [password, problem] of [["kısa", "password_too_short"], ["12345678", "password_too_common"], [DENIZ, "password_is_email"], [undefined, "password_too_short"]] as const) {
    expect(await openVisitor(app).ask("/api/auth/new-password", { code, new_password: password })).toMatchObject({ status: 400, data: { code: problem, field: "new_password" } });
  }
  expect(await deniz.session()).not.toBeNull();
  expect((await set(code, "şöyle güzel çiğ köfte".normalize("NFD"))).status).toBe(200);
  expect(await enter("şöyle güzel çiğ köfte")).toBe(200);
});

test("işlem yarıda kalırsa hiçbir şey değişmez, bağlantı geçerli kalır", async () => {
  await app.db.$client.query("create function patla() returns trigger language plpgsql as $$ begin raise exception 'patladı'; end $$");
  await app.db.$client.query("create trigger patla before delete on session for each row execute function patla()");
  const code = await codeFor();
  expect((await set(code)).status).toBe(500);
  expect(await enter(PASSWORD)).toBe(200);
  await app.db.$client.query("drop trigger patla on session");
  expect((await set(code)).status).toBe(200);
});

test("parolası hiç olmamış hesap da bağlantıyla parola alır", async () => {
  await app.signIn("eski");
  await set(await codeFor("eski@ornek.test"));
  expect(await enter(NEW, "eski@ornek.test")).toBe(200);
});

test("çok yanlış deneyip kilitlenen kişi bağlantıyla hemen girer", async () => {
  const { password } = await app.auth.$context;
  const verify = vi.spyOn(password, "verify").mockResolvedValue(false);
  for (let index = 0; index <= LIMITS.password.max; index++) await enter("yanlış parola");
  verify.mockRestore();
  expect(await enter(PASSWORD)).toBe(429);
  await set(await codeFor());
  expect(await enter(NEW)).toBe(200);
});

test("başka bir siteden kullanılamaz", async () => {
  const code = await codeFor();
  for (const [path, body] of [["", { code, new_password: NEW }], ["/link", { code }]] as const) {
    expect(await openVisitor(app).ask(`/api/auth/new-password${path}`, body, { origin: "https://kotu.test" })).toMatchObject({ status: 403, data: { code: "forbidden_origin" } });
  }
  expect((await link(code)).status).toBe(200);
});

// Her çalıştırma ayrı bir süreçtir, açılışı bir saniyeyi bulur.
describe("işletenin komutu", { timeout: 20_000 }, () => {
  const run = async (args: string[], env: Record<string, string> = {}) => {
    const [{ name } = {}] = await rows("select current_database() as name");
    const settings = { APP_URL, DATABASE_URL: databaseUrl(name as string), BETTER_AUTH_SECRET: "x".repeat(32), ...CONTROLLER };
    return new Promise<{ code: number; out: string; err: string }>((resolve) =>
      execFile("node", ["--import", "tsx", "src/server/new-password-link.ts", ...args], { env: { PATH: process.env.PATH, ...settings, ...env } }, (error, out, err) =>
        resolve({ code: Number(error?.code ?? 0), out, err }),
      ),
    );
  };

  test("kişinin bağlantısını yazar; e-posta büyük harfle de yazılabilir, bağlantı çalışır, günlüğe düşmez", async () => {
    const { code: exit, out, err } = await run([" Deniz@Ornek.TEST "]);
    expect([exit, err]).toEqual([0, ""]);
    const [, address = "", code = ""] = /^((https?:\/\/\S+)\/app\/reset-password#([\w-]{43}))$/m.exec(out)?.slice(1) ?? [];
    expect(address).toBe(APP_URL);
    expect((await set(code)).status).toBe(200);
    expect(await enter(NEW)).toBe(200);
    expect(logged.length).toBeGreaterThan(2);
    for (const secret of [code, NEW, "ornek.test"]) expect(logged.join("\n")).not.toContain(secret);
  });

  test("hesap yoksa, e-posta yazılmadıysa ya da ayar eksikse ne yapılacağını söyler, kod üretmez", async () => {
    expect(await run(["yok@ornek.test"])).toEqual({ code: 1, out: "", err: "Bu e-postayla bir hesap yok.\n" });
    for (const args of [[], ["deniz"], [DENIZ, BORA]]) {
      const { code, err } = await run(args);
      expect([code, err]).toEqual([1, expect.stringContaining("Kullanımı")]);
    }
    expect(await run([DENIZ], { APP_URL: "" })).toMatchObject({ code: 1, out: "", err: expect.stringContaining("APP_URL") });
    expect(await rows("select id from verification")).toEqual([]);
  });

  test("veritabanına ulaşılamazsa yalnızca hatanın kodunu yazar, adresini değil", async () => {
    const { code, out, err } = await run([DENIZ], { DATABASE_URL: "postgres://biri:gizli-parola@127.0.0.1:1/follow" });
    expect({ code, out, err }).toEqual({ code: 1, out: "", err: "Tamamlanamadı; veritabanı hatası: ECONNREFUSED\n" });
  });
});
