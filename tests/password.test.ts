/** E-posta ve parolayla hesap: açma, giriş, kurallar, iki kişinin ayrılığı ve Claude'un isteği. */
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import * as schema from "../src/server/db/auth-schema.ts";
import { getProfile } from "../src/server/services/profile.ts";
import { APP_URL, authorizeUrl, callTool, obtainTokens, pkce, requestToken, startApp, type TestApp } from "./helpers.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ = "deniz@ornek.test";
const PASSWORD = "ıhlamur çayı 7";

let app: TestApp;
let logged: string[];
beforeEach(async () => {
  logged = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
  }
  onTestFinished(() => void vi.restoreAllMocks());
  app = await startApp({ connections: 3 });
});

const count = async (table: string) => Number((await app.db.$client.query(`select count(*) as n from "${table}"`)).rows[0].n);
const counts = async () => [await count("user"), await count("account"), await count("profile"), await count("targets")];
const NONE = [0, 0, 0, 0];
const ONE = [1, 1, 1, 0];

describe("hesap açma", () => {
  test("hesap profiliyle ve hedefsiz açılır, kişi hemen giriş yapmıştır; sonra aynı hesaba girer", async () => {
    const visitor = openVisitor(app);
    const { status, data } = await visitor.signUp(DENIZ, PASSWORD);
    // Oturum anahtarı yalnızca çerezdedir, gövdede değil.
    expect([status, data]).toEqual([200, { url: null }]);
    expect(await counts()).toEqual(ONE);
    const { user } = (await visitor.session())!;
    expect(await getProfile({ db: app.db, userId: user.id })).toMatchObject({ time_zone: "Europe/Istanbul", day_start: "04:00", weight_kg: null });
    // Rıza verilene kadar kişisel veri yoktur.
    expect((await visitor.visit("/api/profile")).status).toBe(403);

    const other = openVisitor(app);
    expect(await other.enter(DENIZ, PASSWORD)).toMatchObject({ status: 200, data: { url: null } });
    expect((await other.session())?.user.id).toBe(user.id);
    expect(await counts()).toEqual(ONE);
  });

  test("ad, resim ve doğrulanmış e-posta istekle gönderilse de yazılmaz", async () => {
    await openVisitor(app).signUp(DENIZ, PASSWORD, { name: "Uydurma", image: "https://kotu.test/r.png", emailVerified: true, id: "ben-seçtim", role: "admin" });
    const [row] = await app.db.select().from(schema.user);
    expect(row).toMatchObject({ email: DENIZ, name: "", image: null, emailVerified: false });
    expect(row?.id).not.toBe("ben-seçtim");
  });

  test("profil yazılamazsa hiçbir satır kalmaz; sonraki deneme hesabı açar", async () => {
    await app.db.$client.query("alter table profile add constraint patla check (day_start <> '04:00') not valid");
    const repair = () => app.db.$client.query("alter table profile drop constraint if exists patla");
    onTestFinished(async () => void (await repair()));
    const visitor = openVisitor(app);
    expect((await visitor.signUp(DENIZ, PASSWORD)).status).toBe(500);
    expect(await visitor.session()).toBeNull();
    expect(await counts()).toEqual(NONE);
    await repair();
    expect((await visitor.signUp(DENIZ, PASSWORD)).status).toBe(200);
    expect(await counts()).toEqual(ONE);
  });

  test("aynı e-posta büyük harfle ya da boşlukla ikinci hesap açamaz; var olanın parolası değişmez", async () => {
    await openVisitor(app).signUp(DENIZ, PASSWORD);
    for (const email of [DENIZ, "Deniz@Ornek.TEST", ` ${DENIZ} `]) {
      const visitor = openVisitor(app);
      expect(await visitor.signUp(email, "bambaşka bir şey")).toMatchObject({
        status: 409,
        data: { code: "email_taken", field: "email", message: "Bu e-postayla bir hesap var." },
      });
      expect(await visitor.session()).toBeNull();
      expect((await visitor.enter(email, PASSWORD)).status).toBe(200);
    }
    expect(await counts()).toEqual(ONE);
  });

  test("aynı anda gelen iki istek iki hesap açmaz; ikincisi hesabın olduğunu öğrenir", async () => {
    const answers = await Promise.all(["deniz@ornek.test", "DENIZ@ornek.test"].map((email) => openVisitor(app).signUp(email, PASSWORD)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(answers.find(({ status }) => status === 409)?.data.code).toBe("email_taken");
    expect(await counts()).toEqual(ONE);
  });

  test.each(["", "deniz", "deniz@", "@ornek.test", "deniz@ornek", "de niz@ornek.test", `${"a".repeat(250)}@ornek.test`])("e-posta olmayan reddedilir: %j", async (email) => {
    for (const ask of ["signUp", "enter"] as const) {
      expect(await openVisitor(app)[ask](email, PASSWORD)).toMatchObject({ status: 400, data: { code: "email_invalid", field: "email" } });
    }
    expect(await counts()).toEqual(NONE);
  });
});

describe("parola kuralı", () => {
  test.each([
    ["1234567", "password_too_short"],
    ["", "password_too_short"],
    // Birleşik yazılınca yedi karakter.
    ["şşşığüö".normalize("NFD"), "password_too_short"],
    [`${"a1".repeat(64)}a`, "password_too_long"],
    ["11111111", "password_too_common"],
    ["12345678", "password_too_common"],
    ["1234567890", "password_too_common"],
    ["0987654321", "password_too_common"],
    ["abcdefgh", "password_too_common"],
    ["PassWord123", "password_too_common"],
    ["Şifre123", "password_too_common"],
    ["GALATASARAY", "password_too_common"],
    ["Fenerbahçe1907", "password_too_common"],
    ["PixBowl123", "password_too_common"],
    ["Deniz.Yildiz@ornek.test", "password_is_email"],
    ["deniz.yildiz", "password_is_email"],
    ["DENİZ.YILDIZ", "password_is_email"],
  ])("%j kabul edilmez: %s", async (password, code) => {
    const { status, data } = await openVisitor(app).signUp("deniz.yildiz@ornek.test", password);
    expect([status, data.code, data.field]).toEqual([400, code, "password"]);
    if (password) expect(data.message).not.toContain(password);
    expect(await counts()).toEqual(NONE);
  });

  test("bileşim kuralı yoktur; boşluk, Türkçe harf ve simge serbesttir, baştaki ve sondaki boşluk da parolanındır", async () => {
    for (const [index, password] of ["ağaçaltı", "bir iki üç dört", " kenar boşluklu ", "🍋🍋🍓🍓🍋🍋🍓🍓", "x7".repeat(64), "🍋🍓".repeat(64)].entries()) {
      const email = `kisi${index}@ornek.test`;
      expect((await openVisitor(app).signUp(email, password)).status, password).toBe(200);
      expect((await openVisitor(app).enter(email, password)).status, password).toBe(200);
    }
    expect((await openVisitor(app).enter("kisi2@ornek.test", "kenar boşluklu")).status).toBe(401);
  });

  test("aynı parola bileşik ve ayrık harflerle aynıdır", async () => {
    const password = "şöyle güzel çiğ köfte";
    expect(password.normalize("NFD")).not.toBe(password);
    await openVisitor(app).signUp("bir@ornek.test", password.normalize("NFD"));
    await openVisitor(app).signUp("iki@ornek.test", password);
    expect((await openVisitor(app).enter("bir@ornek.test", password)).status).toBe(200);
    expect((await openVisitor(app).enter("iki@ornek.test", password.normalize("NFD"))).status).toBe(200);
  });
});

describe("yanlış giriş", () => {
  test("olmayan hesapla yanlış parola aynı yanıtı alır; ikisinde de bir özet hesaplanır", async () => {
    await openVisitor(app).signUp(DENIZ, PASSWORD);
    const { password } = await app.auth.$context;
    const work = [vi.spyOn(password, "hash"), vi.spyOn(password, "verify")];
    const seen = [];
    for (const email of [DENIZ, "yok@ornek.test"]) {
      for (const spy of work) spy.mockClear();
      const visitor = openVisitor(app);
      const { status, headers, data } = await visitor.enter(email, "yanlış parola");
      expect(await visitor.session()).toBeNull();
      seen.push({ status, headers: [...headers], data, hashes: work.reduce((sum, { mock }) => sum + mock.calls.length, 0) });
    }
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[0]).toMatchObject({ status: 401, data: { code: "wrong_credentials", message: "E-posta ya da parola yanlış." }, hashes: 1 });
  });

  test("parolası olmayan hesaba boş ya da uydurma parolayla girilemez", async () => {
    await app.signIn("eski");
    for (const password of ["", "null", "undefined", "yanlış parola"]) {
      expect((await openVisitor(app).enter("eski@ornek.test", password)).status, password).toBeGreaterThanOrEqual(400);
    }
  });

  test.each([{ password: { length: 9 } }, { password: ["a"] }, { email: { $ne: "" } }, { password: null }])("metin olmayan alan reddedilir: %j", async (fields) => {
    await openVisitor(app).signUp(DENIZ, PASSWORD);
    for (const path of ["sign-in", "sign-up"]) {
      expect((await openVisitor(app).ask(`/api/auth/${path}/email`, { email: DENIZ, password: PASSWORD, ...fields })).status).toBe(400);
    }
  });
});

test("başka bir siteden giriş yapılamaz ve hesap açılamaz", async () => {
  await openVisitor(app).signUp(DENIZ, PASSWORD);
  for (const headers of [{ origin: "https://kotu.test" }, { origin: "null" }, { origin: "" }]) {
    const visitor = openVisitor(app);
    expect(await visitor.enter(DENIZ, PASSWORD, {}, headers)).toMatchObject({ status: 403, data: { code: "forbidden_origin" } });
    expect(await visitor.signUp("bora@ornek.test", PASSWORD, {}, headers)).toMatchObject({ status: 403, data: { code: "forbidden_origin" } });
    expect(visitor.jar.size).toBe(0);
  }
  expect(await counts()).toEqual(ONE);
});

describe("parola değiştirme", () => {
  const change = (visitor: ReturnType<typeof openVisitor>, current_password: string, new_password: string, email = DENIZ) =>
    visitor.ask("/api/auth/change-password", { current_password, new_password }, { "x-shown-account": encodeURIComponent(email) });

  test("öteki cihazların oturumu kapanır, bu tarayıcı açık kalır; eski parola artık girmez", async () => {
    const [phone, laptop] = [openVisitor(app), openVisitor(app)];
    await phone.signUp(DENIZ, PASSWORD);
    await laptop.enter(DENIZ, PASSWORD);
    const { status, data } = await change(phone, PASSWORD, "yepyeni bir parola");
    expect([status, data]).toEqual([200, { changed: true }]);
    expect((await phone.session())?.user.email).toBe(DENIZ);
    expect(await laptop.session()).toBeNull();
    expect((await openVisitor(app).enter(DENIZ, PASSWORD)).status).toBe(401);
    expect((await openVisitor(app).enter(DENIZ, "yepyeni bir parola")).status).toBe(200);
  });

  test("Claude'un bağlantısı sürer: eldeki belirteç çalışır, yenisi alınır", async () => {
    const [visitor, laptop] = [openVisitor(app), openVisitor(app)];
    await visitor.signUp(DENIZ, PASSWORD);
    await laptop.enter(DENIZ, PASSWORD);
    // Bağlantı, kapanacak oturumla kurulur.
    const { access_token, refresh_token = "" } = await obtainTokens(app, { cookie: laptop.cookie() });
    expect((await change(visitor, PASSWORD, "yepyeni bir parola")).status).toBe(200);
    expect(await laptop.session()).toBeNull();
    expect((await callTool(app, access_token, "get_profile")).status).toBe(200);
    const renewed = await requestToken(app, { grant_type: "refresh_token", refresh_token });
    expect(renewed.status).toBe(200);
    expect((await callTool(app, renewed.body.access_token as string, "get_profile")).status).toBe(200);
  });

  test("şimdiki parola yanlışsa, yenisi kurala uymuyorsa ya da sayfa başka hesabı gösteriyorsa hiçbir şey değişmez", async () => {
    const visitor = openVisitor(app);
    await visitor.signUp(DENIZ, PASSWORD);
    const other = openVisitor(app);
    await other.enter(DENIZ, PASSWORD);
    expect(await change(visitor, "yanlış parola", "yepyeni bir parola")).toMatchObject({ status: 403, data: { code: "wrong_password", field: "password", message: "Parola yanlış." } });
    expect(await change(visitor, "", "yepyeni bir parola")).toMatchObject({ status: 400, data: { code: "password_missing", field: "password" } });
    expect(await change(visitor, PASSWORD, "12345678")).toMatchObject({ status: 400, data: { code: "password_too_common", field: "new_password" } });
    expect(await change(visitor, PASSWORD, DENIZ)).toMatchObject({ status: 400, data: { code: "password_is_email", field: "new_password" } });
    expect(await change(visitor, PASSWORD, "yepyeni bir parola", "bora@ornek.test")).toMatchObject({ status: 409, data: { code: "account_changed" } });
    expect((await change(openVisitor(app), PASSWORD, "yepyeni bir parola")).status).toBe(401);
    expect(await other.session()).not.toBeNull();
    expect((await openVisitor(app).enter(DENIZ, PASSWORD)).status).toBe(200);
  });
});

describe("Claude'un isteğiyle gelen kişi", () => {
  async function arrive(state: string) {
    const visitor = openVisitor(app);
    const address = authorizeUrl({ challenge: pkce().challenge });
    address.searchParams.set("state", state);
    const { search, pathname } = (await visitor.visit(address)).location!;
    expect(pathname).toBe("/app/login");
    return { visitor, oauth_query: search.slice(1) };
  }
  const expectConsent = async (visitor: ReturnType<typeof openVisitor>, url: string | null | undefined, state: string) => {
    const location = new URL(url ?? "", APP_URL);
    expect([location.origin, location.pathname, location.searchParams.get("state")]).toEqual([APP_URL, "/app/consent", state]);
    const { status, response } = await visitor.visit(`/api/consent${location.search}`);
    expect(status).toBe(200);
    expect(await response.json()).toMatchObject({ email: DENIZ, clientName: "Claude", hasConsent: false });
  };

  test("yeni hesap açan da var olan hesaba giren de o isteğin onayına varır", async () => {
    const first = await arrive("ilk-istek");
    await expectConsent(first.visitor, (await first.visitor.signUp(DENIZ, PASSWORD, { oauth_query: first.oauth_query })).data.url, "ilk-istek");
    const second = await arrive("ikinci-istek");
    expect((await second.visitor.enter(DENIZ, "yanlış parola", { oauth_query: second.oauth_query })).status).toBe(401);
    await expectConsent(second.visitor, (await second.visitor.enter(DENIZ, PASSWORD, { oauth_query: second.oauth_query })).data.url, "ikinci-istek");
    expect(await counts()).toEqual(ONE);
  });

  test("değiştirilmiş ya da süresi dolmuş istekle ne giriş yapılır ne hesap açılır", async () => {
    await openVisitor(app).signUp(DENIZ, PASSWORD);
    const { visitor, oauth_query } = await arrive("istek");
    const refused = { status: 400, data: { code: "request_expired" } };
    const forged = oauth_query.replace("claude.ai", "kotu.test");
    expect(await visitor.enter(DENIZ, PASSWORD, { oauth_query: forged })).toMatchObject(refused);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60 * 60_000 });
    onTestFinished(() => void vi.useRealTimers());
    expect(await visitor.enter(DENIZ, PASSWORD, { oauth_query })).toMatchObject(refused);
    expect(await visitor.signUp("bora@ornek.test", PASSWORD, { oauth_query })).toMatchObject(refused);
    expect(visitor.jar.size).toBe(0);
    expect(await counts()).toEqual(ONE);
  });
});

test("parola hiçbir yerde açık durmaz: veritabanında özeti vardır; ne parola ne özet ne e-posta günlüğe ve yanıtlara düşer", async () => {
  const [visitor, stranger] = [openVisitor(app), openVisitor(app)];
  const answers: string[] = [];
  const keep = async ({ data }: { data: object }) => void answers.push(JSON.stringify(data));
  await keep(await visitor.signUp(DENIZ, PASSWORD));
  await keep(await stranger.signUp(DENIZ, PASSWORD));
  await keep(await stranger.enter(DENIZ, `${PASSWORD}x`));
  await keep(await stranger.enter(`yok-${DENIZ}`, PASSWORD));
  await keep(await stranger.enter(DENIZ, PASSWORD));
  await Promise.all([1, 2].map(async () => keep(await openVisitor(app).signUp("bora@ornek.test", PASSWORD))));
  await keep(await visitor.ask("/api/auth/change-password", { current_password: PASSWORD, new_password: `${PASSWORD} yeni` }, { "x-shown-account": encodeURIComponent(DENIZ) }));
  vi.spyOn(app.auth, "handler").mockRejectedValueOnce(new Error(`bozuk: ${PASSWORD} ${DENIZ}`));
  await keep(await stranger.enter(DENIZ, `${PASSWORD} yeni`));
  for (const path of ["/api/auth/get-session", "/api/export", "/api/account", "/api/start"]) answers.push(await (await visitor.visit(path)).response.text());

  const hashes = (await app.db.select().from(schema.account)).map(({ password }) => password ?? "");
  expect(hashes).toHaveLength(2);
  for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  const dump = [];
  for (const table of ["user", "account", "session", "verification"]) dump.push(...(await app.db.$client.query(`select t::text as row from "${table}" t`)).rows.map(({ row }) => row as string));
  expect(dump.join("\n")).not.toContain("ıhlamur");

  expect(logged.length).toBeGreaterThan(8);
  for (const secret of ["ıhlamur", encodeURIComponent("ıhlamur"), "ornek.test", ...hashes]) expect(logged.join("\n")).not.toContain(secret);
  for (const secret of ["ıhlamur", ...hashes]) expect(answers.join("\n")).not.toContain(secret);
});
