/** Google ile giriş, Google'ın yerine `google.ts` geçerek: gerçek adresler, imzalar ve PKCE; ağ yok. */
import { afterAll, beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import * as schema from "../src/server/db/auth-schema.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { APP_URL, authorizeUrl, pkce, startApp, type TestApp } from "./helpers.ts";
import { backFrom, chooseAccount, fetchWithFakeGoogle, GOOGLE_TOKENS, idToken, type Person } from "./google.ts";
import { freeEntry } from "./services/helpers.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ: Person = { sub: "1001", email: "deniz@ornek.test", name: "Deniz Yıldız" };
const BORA: Person = { sub: "1002", email: "bora@ornek.test", name: "Bora Kaya" };

vi.stubGlobal("fetch", fetchWithFakeGoogle);
afterAll(() => void vi.unstubAllGlobals());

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

describe("hesap ve giriş", () => {
  test("ilk giriş hesabı profili ve hedefleriyle açar, ikincisi aynı hesaba girer", async () => {
    const visitor = openVisitor(app);
    const back = await visitor.signIn(DENIZ);
    expect([back.status, back.location?.href]).toEqual([302, `${APP_URL}/`]);
    expect((await visitor.session())?.user).toMatchObject({ name: "Deniz Yıldız", email: "deniz@ornek.test" });
    expect((await visitor.visit("/api/export")).status).toBe(200);
    // Rıza verilene kadar kişisel veri yoktur.
    expect((await visitor.visit("/api/profile")).status).toBe(403);
    expect(await counts()).toEqual([1, 1, 1, 17]);

    const other = openVisitor(app);
    await other.signIn(DENIZ);
    expect((await other.session())?.user.id).toBe((await visitor.session())?.user.id);
    expect(await counts()).toEqual([1, 1, 1, 17]);
  });

  test("Google'a yalnızca kimlik izinleri ve hesap seçtirme isteği gider", async () => {
    const { searchParams } = new URL(await openVisitor(app).startGoogle());
    expect(searchParams.get("scope")?.split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(searchParams.get("prompt")).toBe("select_account");
    expect(searchParams.get("redirect_uri")).toBe(`${APP_URL}/api/auth/callback/google`);
    expect(searchParams.has("include_granted_scopes")).toBe(false);
    expect(searchParams.has("access_type")).toBe(false);
  });

  test("aynı kişinin aynı anda iki ilk girişi tek hesap ve tek takım hedef bırakır; ikisi de sonunda aynı hesaptadır", async () => {
    const tabs = [openVisitor(app), openVisitor(app)];
    const addresses = await Promise.all(tabs.map((tab) => tab.startGoogle()));
    await Promise.all(tabs.map((tab, index) => tab.visit(chooseAccount(addresses[index]!, DENIZ))));
    expect(await counts()).toEqual([1, 1, 1, 17]);
    // Yarışı kaybeden sekme olduysa yeniden denemesi yeter.
    for (const tab of tabs) if (!(await tab.session())) await tab.signIn(DENIZ);
    expect(new Set(await Promise.all(tabs.map(async (tab) => (await tab.session())?.user.id))).size).toBe(1);
    expect(await counts()).toEqual([1, 1, 1, 17]);
  });

  test("başlangıç satırları yazılamazsa hiçbir satır kalmaz, kişi giriş sayfasına döner; sonraki deneme hesabı açar", async () => {
    await app.db.$client.query("alter table targets add constraint patla check (nutrient_key <> 'iron') not valid");
    const repair = () => app.db.$client.query("alter table targets drop constraint if exists patla");
    onTestFinished(async () => void (await repair()));
    const visitor = openVisitor(app);
    expect((await visitor.signIn(DENIZ)).location?.href).toBe(`${APP_URL}/giris?error=unable_to_create_user`);
    expect(await visitor.session()).toBeNull();
    expect(await counts()).toEqual([0, 0, 0, 0]);
    await repair();
    await visitor.signIn(DENIZ);
    expect(await counts()).toEqual([1, 1, 1, 17]);
  });
});

test("e-posta ve parolayla hesap açılamaz ve girilemez", async () => {
  const visitor = openVisitor(app);
  const body = { name: "Biri", email: "biri@ornek.test", password: "uzun-bir-parola-123" };
  for (const path of ["sign-up/email", "sign-in/email"]) {
    expect((await visitor.post(`/api/auth/${path}`, body)).status).toBeGreaterThanOrEqual(400);
  }
  expect(await visitor.session()).toBeNull();
  expect(await counts()).toEqual([0, 0, 0, 0]);
});

test("Google'ın başka bir yerde verdiği kimlik belirteciyle, sayfadan geçmeden girilemez", async () => {
  const visitor = openVisitor(app);
  const { status } = await visitor.post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/", idToken: { token: idToken(DENIZ) } });
  expect(status).toBeGreaterThanOrEqual(400);
  expect(await visitor.session()).toBeNull();
  expect(await counts()).toEqual([0, 0, 0, 0]);
});

describe("kimlik Google'ın numarasıdır", () => {
  const dataOf = async (visitor: ReturnType<typeof openVisitor>) => ({ db: app.db, userId: (await visitor.session())!.user.id });

  test("e-postası değişen kişi aynı hesaba girer ve yeni e-postasını görür", async () => {
    const visitor = openVisitor(app);
    await visitor.signIn(DENIZ);
    await createEntries(await dataOf(visitor), { actor: "manual" }, { entries: [freeEntry()] });
    await visitor.signIn({ ...DENIZ, email: "yeni@ornek.test" });
    expect((await visitor.session())?.user.email).toBe("yeni@ornek.test");
    expect((await listEntries(await dataOf(visitor))).total).toBe(1);
    expect(await counts()).toEqual([1, 1, 1, 17]);
  });

  test("aynı e-postayla gelen başka bir Google hesabı ötekinin hesabına giremez ve ona bağlanmaz", async () => {
    await openVisitor(app).signIn(DENIZ);
    const stranger = openVisitor(app);
    expect((await stranger.signIn({ ...BORA, email: DENIZ.email })).location?.href).toBe(`${APP_URL}/giris?error=account_not_linked`);
    expect(await stranger.session()).toBeNull();
    expect((await stranger.visit("/api/profile")).status).toBe(401);
    expect(await counts()).toEqual([1, 1, 1, 17]);
  });

  test.each([
    ["başka bir hesapta yazılı", { email: DENIZ.email }],
    ["doğrulanmamış", { email: "yeni@ornek.test", email_verified: false }],
  ])("yeni e-postası %s olan kişi kendi hesabına girer, eski e-postası kalır", async (_, change) => {
    await openVisitor(app).signIn(DENIZ);
    const visitor = openVisitor(app);
    await visitor.signIn(BORA);
    const { userId } = await dataOf(visitor);
    expect((await visitor.signIn({ ...BORA, ...change, name: "Bora K." })).location?.href).toBe(`${APP_URL}/`);
    expect((await visitor.session())?.user).toMatchObject({ id: userId, email: BORA.email, name: "Bora K.", emailVerified: true });
  });
});

describe("oturum açmayan dönüşler giriş sayfasına gelir", () => {
  const expectRefused = async (visitor: ReturnType<typeof openVisitor>, location: URL | null, error: string) => {
    expect([location?.origin, location?.pathname, location?.searchParams.get("error")]).toEqual([APP_URL, "/giris", error]);
    expect(await visitor.session()).toBeNull();
    expect(await counts()).toEqual([0, 0, 0, 0]);
  };

  test("doğrulanmamış e-posta", async () => {
    const visitor = openVisitor(app);
    await expectRefused(visitor, (await visitor.signIn({ ...DENIZ, email_verified: false })).location, "email_not_verified");
  });

  test("Google'da vazgeçen", async () => {
    const visitor = openVisitor(app);
    await expectRefused(visitor, (await visitor.visit(backFrom(await visitor.startGoogle(), { error: "access_denied" }))).location, "access_denied");
  });

  test("uydurma, eksik ve süresi geçmiş state", async () => {
    const visitor = openVisitor(app);
    const address = await visitor.startGoogle();
    const forged = new URL(chooseAccount(address, DENIZ));
    forged.searchParams.set("state", "uydurma");
    await expectRefused(visitor, (await visitor.visit(forged)).location, "state_mismatch");
    forged.searchParams.delete("state");
    await expectRefused(visitor, (await visitor.visit(forged)).location, "state_not_found");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60_000 });
    onTestFinished(() => void vi.useRealTimers());
    await expectRefused(visitor, (await visitor.visit(chooseAccount(address, DENIZ))).location, "state_mismatch");
  });

  test("başka bir tarayıcıda başlamış giriş", async () => {
    const [visitor, victim] = [openVisitor(app), openVisitor(app)];
    await expectRefused(victim, (await victim.visit(chooseAccount(await visitor.startGoogle(), DENIZ))).location, "state_mismatch");
  });

  test("Google'ın kabul etmediği kod", async () => {
    const visitor = openVisitor(app);
    const code = Buffer.from(JSON.stringify({ person: DENIZ, challenge: "baska" })).toString("base64url");
    await expectRefused(visitor, (await visitor.visit(backFrom(await visitor.startGoogle(), { code }))).location, "invalid_code");
  });

  test("ikinci kez kullanılan dönüş adresi yeni oturum açmaz", async () => {
    const visitor = openVisitor(app);
    const back = chooseAccount(await visitor.startGoogle(), DENIZ);
    await visitor.visit(back);
    const again = openVisitor(app);
    for (const [name, value] of visitor.jar) if (!name.includes("session_token")) again.jar.set(name, value);
    expect((await again.visit(back)).location?.href).toBe(`${APP_URL}/giris?error=state_mismatch`);
    expect(await again.session()).toBeNull();
    expect(await count("session")).toBe(1);
  });

  test("beklenmeyen hatada da sayfa açılır", async () => {
    const visitor = openVisitor(app);
    const back = chooseAccount(await visitor.startGoogle(), DENIZ);
    vi.spyOn(app.auth, "handler").mockRejectedValueOnce(new Error("bozuk"));
    expect((await visitor.visit(back)).location?.href).toBe(`${APP_URL}/giris?error=server_error`);
  });
});

test.each(["https://kotu.test/", "//kotu.test", "/\\kotu.test", "https://beslenme.test.kotu.test/", "javascript:alert(1)"])(
  "girişten sonra başka siteye dönülemez: %s",
  async (address) => {
    for (const field of ["callbackURL", "errorCallbackURL", "newUserCallbackURL"]) {
      const { status } = await openVisitor(app).post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/", [field]: address });
      expect(status, field).toBe(403);
    }
    expect(await count("verification")).toBe(0);
  },
);

test("başka bir siteden giriş başlatılamaz", async () => {
  const { status } = await openVisitor(app).post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/" }, { origin: "https://kotu.test", cookie: "a=b" });
  expect(status).toBe(403);
});

test("Google'ın belirteçleri ve resmin adresi saklanmaz; günlükte ad, e-posta, numara ve belirteç yoktur", async () => {
  const visitor = openVisitor(app);
  await visitor.signIn(DENIZ);
  await visitor.signIn({ ...DENIZ, email: "yeni@ornek.test" });
  await openVisitor(app).signIn({ ...BORA, email: "yeni@ornek.test" });
  await openVisitor(app).signIn({ ...BORA, email_verified: false });
  await visitor.visit(backFrom(await visitor.startGoogle(), { error: "access_denied", error_description: "deniz@ornek.test" }));

  const [account] = await app.db.select().from(schema.account);
  expect(account).toMatchObject({ providerId: "google", accountId: DENIZ.sub, accessToken: null, refreshToken: null, idToken: null });
  const stored = [];
  for (const table of ["user", "account", "session", "verification"]) {
    stored.push(...(await app.db.$client.query(`select t::text as row from "${table}" t`)).rows.map(({ row }) => row as string));
  }
  const secrets = [GOOGLE_TOKENS.access, GOOGLE_TOKENS.refresh, "eyJ", "googleusercontent"];
  for (const secret of secrets) expect(stored.join("\n")).not.toContain(secret);
  expect(logged.length).toBeGreaterThan(5);
  for (const secret of [...secrets, "ornek.test", "Deniz", "Bora", DENIZ.sub, BORA.sub]) expect(logged.join("\n")).not.toContain(secret);
});

test("Claude'un isteğiyle gelen yeni ve eski kullanıcı Google'dan dönünce o isteğin onayına varır", async () => {
  for (const state of ["ilk-istek", "ikinci-istek"]) {
    const visitor = openVisitor(app);
    const address = authorizeUrl({ challenge: pkce().challenge });
    address.searchParams.set("state", state);
    const login = (await visitor.visit(address)).location!;
    expect(login.pathname).toBe("/giris");
    const { location } = await visitor.signIn(DENIZ, { oauth_query: login.search.slice(1), errorCallbackURL: `/giris${login.search}` });
    expect([location?.pathname, location?.searchParams.get("state")]).toEqual(["/onay", state]);
    expect((await visitor.visit(`/api/consent${location!.search}`)).status).toBe(200);
  }
  expect(await counts()).toEqual([1, 1, 1, 17]);
});

test("Claude'un isteğiyle gelip Google'da vazgeçen kişi aynı istekle giriş sayfasındadır ve yeniden deneyebilir", async () => {
  const visitor = openVisitor(app);
  const login = (await visitor.visit(authorizeUrl({ challenge: pkce().challenge }))).location!;
  const options = { oauth_query: login.search.slice(1), errorCallbackURL: `/giris${login.search}` };
  const { location } = await visitor.visit(backFrom(await visitor.startGoogle(options), { error: "access_denied" }));
  expect([location?.pathname, location?.searchParams.get("error")]).toEqual(["/giris", "access_denied"]);
  expect((await visitor.signIn(DENIZ, options)).location?.pathname).toBe("/onay");
});
