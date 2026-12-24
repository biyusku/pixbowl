/** Hesabın silinmesi: hangi oturumla, hangi hesap. Hiçbir satır kalmadığını two-users.test.ts denetler. */
import { afterAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { deleteAccount } from "../src/server/auth/delete-account.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { mine, writeAs } from "../src/server/db/user.ts";
import { profile } from "../src/server/db/nutrition-schema.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { addUser, openTestUser } from "./database.ts";
import { fetchWithFakeGoogle, type Person } from "./google.ts";
import { APP_URL, startApp, type TestApp } from "./helpers.ts";
import { freeEntry } from "./services/helpers.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ: Person = { sub: "1001", email: "deniz@ornek.test", name: "Deniz Yıldız" };
const BORA: Person = { sub: "1002", email: "bora@ornek.test", name: "Bora Kaya" };
const DAY = 24 * 60 * 60 * 1000;

vi.stubGlobal("fetch", fetchWithFakeGoogle);
afterAll(() => void vi.unstubAllGlobals());

let app: TestApp;
beforeEach(async () => {
  app = await startApp();
  onTestFinished(() => void vi.useRealTimers());
});

type Visitor = ReturnType<typeof openVisitor>;
const remove = async (visitor: Visitor, email: string, headers: Record<string, string> = {}) => {
  const { status, response } = await visitor.visit("/api/account", {
    method: "DELETE",
    headers: { origin: APP_URL, accept: "application/json", ...shownAccount(email), ...headers },
  });
  return { status, code: ((await response.json()) as { code?: string }).code };
};
const readAccount = async (visitor: Visitor) => (await visitor.visit("/api/account")).response.json();
const emails = async () => (await app.db.$client.query<{ email: string }>("select email from \"user\" order by email")).rows.map(({ email }) => email);

async function signIn(person: Person) {
  const visitor = openVisitor(app);
  await visitor.signIn(person);
  return visitor;
}
const later = (ms: number) => vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ms });

test("silinen hesabın sahibi aynı Google hesabıyla girince boş bir hesap açılır", async () => {
  const visitor = await signIn(DENIZ);
  const first = (await visitor.session())!.user.id;
  await createEntries({ db: app.db, userId: first }, { actor: "claude" }, { entries: [freeEntry()] });
  expect(await remove(visitor, DENIZ.email)).toMatchObject({ status: 200 });
  expect(visitor.jar.size).toBe(0);
  expect(await emails()).toEqual([]);

  await visitor.signIn(DENIZ);
  const { user } = (await visitor.session())!;
  expect(user.id).not.toBe(first);
  expect((await listEntries({ db: app.db, userId: user.id })).total).toBe(0);
});

test("bir günden eski oturumla silinmez; her gün kullanılıp uzayan oturum da eskidir, yeniden giriş yeter", async () => {
  const visitor = await signIn(DENIZ);
  later(DAY - 60_000);
  expect(await readAccount(visitor)).toMatchObject({ recent: true });
  later(2 * 60_000);
  for (let day = 0; day < 3; day++) {
    expect(await readAccount(visitor), `${day}. gün`).toMatchObject({ recent: false });
    expect(await remove(visitor, DENIZ.email)).toEqual({ status: 403, code: "sign_in_again" });
    later(DAY);
  }
  expect(await emails()).toEqual([DENIZ.email]);
  await visitor.signIn(DENIZ);
  expect(await remove(visitor, DENIZ.email)).toMatchObject({ status: 200 });
});

test("pencere bir hesabı gösterirken başka hesap oturumdaysa ikisi de silinmez", async () => {
  const visitor = await signIn(DENIZ);
  await visitor.signIn(BORA);
  expect(await remove(visitor, DENIZ.email)).toEqual({ status: 409, code: "account_changed" });
  // Hangi hesabı gösterdiğini söylemeyen istek de silmez.
  expect(await remove(visitor, "")).toEqual({ status: 409, code: "account_changed" });
  expect(await emails()).toEqual([BORA.email, DENIZ.email]);
  expect(await remove(visitor, BORA.email)).toMatchObject({ status: 200 });
  expect(await emails()).toEqual([DENIZ.email]);
});

test("başka siteden gelen ya da oturumu olmayan silme isteği reddedilir", async () => {
  const visitor = await signIn(DENIZ);
  expect(await remove(visitor, DENIZ.email, { origin: "https://kotu.example" })).toEqual({ status: 403, code: "forbidden_origin" });
  const { response } = await visitor.visit("/api/account", { method: "DELETE", headers: shownAccount(DENIZ.email) });
  expect(response.status).toBe(403);
  expect(await remove(openVisitor(app), DENIZ.email)).toEqual({ status: 401, code: "unauthorized" });
  expect(await emails()).toEqual([DENIZ.email]);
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
