/** Hesabın silinmesi: hangi parolayla, hangi hesap. Hiçbir satır kalmadığını two-users.test.ts denetler. */
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { deleteAccount } from "../src/server/auth/delete-account.ts";
import { TooBusy } from "../src/server/auth/password.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { mine, writeAs } from "../src/server/db/user.ts";
import { profile } from "../src/server/db/nutrition-schema.ts";
import { LIMITS } from "../src/server/http/limits.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { addUser, openTestUser, PASSWORD } from "./database.ts";
import { APP_URL, startApp, type TestApp } from "./helpers.ts";
import { freeEntry } from "./services/helpers.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ = "deniz@ornek.test";
const BORA = "bora@ornek.test";

let app: TestApp;
beforeEach(async () => {
  app = await startApp();
});

type Visitor = ReturnType<typeof openVisitor>;
const remove = async (visitor: Visitor, email: string, password: unknown = PASSWORD, headers: Record<string, string> = {}) => {
  const { status, response } = await visitor.visit("/api/account", {
    method: "DELETE",
    headers: { origin: APP_URL, accept: "application/json", "content-type": "application/json", ...shownAccount(email), ...headers },
    body: JSON.stringify({ password }),
  });
  return { status, code: ((await response.json()) as { code?: string }).code };
};
const emails = async () => (await app.db.$client.query<{ email: string }>("select email from \"user\" order by email")).rows.map(({ email }) => email);

async function open(email: string) {
  const visitor = openVisitor(app);
  await visitor.signUp(email, PASSWORD);
  return visitor;
}

test("silinen hesabın e-postasıyla girilemez; yeniden hesap açılınca boştur", async () => {
  const visitor = await open(DENIZ);
  const first = (await visitor.session())!.user.id;
  await createEntries({ db: app.db, userId: first }, { actor: "claude" }, { entries: [freeEntry()] });
  expect(await remove(visitor, DENIZ)).toMatchObject({ status: 200 });
  expect(visitor.jar.size).toBe(0);
  expect(await emails()).toEqual([]);

  expect((await visitor.enter(DENIZ, PASSWORD)).status).toBe(401);
  await visitor.signUp(DENIZ, PASSWORD);
  const { user } = (await visitor.session())!;
  expect(user.id).not.toBe(first);
  expect((await listEntries({ db: app.db, userId: user.id })).total).toBe(0);
});

test("parolasız ya da yanlış parolayla silinmez; ayrık harfli yazılışı doğru sayılır", async () => {
  const visitor = await open(DENIZ);
  await openVisitor(app).signUp(BORA, "boranın parolası");
  for (const missing of ["", null, 7, { length: 9 }]) expect(await remove(visitor, DENIZ, missing)).toEqual({ status: 400, code: "password_missing" });
  // Başka bir hesabın parolası da işe yaramaz.
  for (const wrong of ["yanlış parola", "boranın parolası"]) expect(await remove(visitor, DENIZ, wrong)).toEqual({ status: 403, code: "wrong_password" });
  expect(await emails()).toEqual([BORA, DENIZ]);
  expect(await remove(visitor, DENIZ, PASSWORD.normalize("NFD"))).toMatchObject({ status: 200 });
  expect(await emails()).toEqual([BORA]);
});

test("parolası olmayan eski hesap parola uydurularak silinemez", async () => {
  const visitor = await open(DENIZ);
  await app.db.$client.query("update account set password = null");
  expect(await remove(visitor, DENIZ)).toEqual({ status: 403, code: "wrong_password" });
  await app.db.$client.query("delete from account");
  expect(await remove(visitor, DENIZ)).toEqual({ status: 403, code: "wrong_password" });
  expect(await emails()).toEqual([DENIZ]);
});

test("silmede yanlış parola girişle aynı sınıra girer; sınırdan sonra doğrusuyla da silinmez", async () => {
  const visitor = await open(DENIZ);
  for (let index = 0; index < LIMITS.password.max; index++) {
    if (index % 2 === 0) expect((await remove(visitor, DENIZ, "yanlış parola")).status).toBe(403);
    else expect((await openVisitor(app).enter(DENIZ, "yanlış parola")).status).toBe(401);
  }
  expect(await remove(visitor, DENIZ)).toEqual({ status: 429, code: "too_many_attempts" });
  expect(await emails()).toEqual([DENIZ]);
});

test("sunucu yoğunken silinmez, yeniden denemesi söylenir", async () => {
  const visitor = await open(DENIZ);
  vi.spyOn((await app.auth.$context).password, "verify").mockRejectedValueOnce(new TooBusy());
  onTestFinished(() => void vi.restoreAllMocks());
  expect(await remove(visitor, DENIZ)).toEqual({ status: 503, code: "busy" });
  expect(await emails()).toEqual([DENIZ]);
});

test("pencere bir hesabı gösterirken başka hesap oturumdaysa ikisi de silinmez", async () => {
  const visitor = await open(DENIZ);
  await visitor.signUp(BORA, PASSWORD);
  expect(await remove(visitor, DENIZ)).toEqual({ status: 409, code: "account_changed" });
  // Hangi hesabı gösterdiğini söylemeyen istek de silmez.
  expect(await remove(visitor, "")).toEqual({ status: 409, code: "account_changed" });
  expect(await emails()).toEqual([BORA, DENIZ]);
  expect(await remove(visitor, BORA)).toMatchObject({ status: 200 });
  expect(await emails()).toEqual([DENIZ]);
});

test("başka siteden gelen ya da oturumu olmayan silme isteği reddedilir", async () => {
  const visitor = await open(DENIZ);
  expect(await remove(visitor, DENIZ, PASSWORD, { origin: "https://kotu.example" })).toEqual({ status: 403, code: "forbidden_origin" });
  const { response } = await visitor.visit("/api/account", { method: "DELETE", headers: shownAccount(DENIZ), body: JSON.stringify({ password: PASSWORD }) });
  expect(response.status).toBe(403);
  expect(await remove(openVisitor(app), DENIZ)).toEqual({ status: 401, code: "unauthorized" });
  expect(await emails()).toEqual([DENIZ]);
});

test("yazma sürerken silinince ikisi kilitlenmez: yazma biter, sonra hesap silinir", async () => {
  const me = await openTestUser({ max: 3 });
  await addUser(me.db, "oteki");
  let locked = () => {};
  const ready = new Promise<void>((resolve) => (locked = resolve));
  const writing = writeAs(me, async (user) => {
    await user.tx.select({ user_id: profile.user_id }).from(profile).where(mine(profile, user)).for("update");
    locked();
    // Silme isteği bu sırada bekler; yazma kullanıcı satırına dokunan (yabancı anahtarlı) bir ekleme yapar.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await user.tx.execute(`insert into client_requests values ('${user.userId}', 'k', 'x', 'x', '{}', now())`);
  });
  await ready;
  await Promise.all([writing, deleteAccount(me)]);
  const { rows } = await me.db.$client.query('select id from "user"');
  expect(rows).toEqual([{ id: "oteki" }]);
  // Silmeyi beklemiş yazma da hiçbir şey bırakmaz.
  await expect(createEntries(me, { actor: "claude" }, { entries: [freeEntry()] })).rejects.toThrow();
});
