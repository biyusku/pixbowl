/** Yeni hesap: kullanıcı, Google bağı, profil ve hazır hedefler birlikte oluşur ya da hiçbiri oluşmaz. */
import { expect, onTestFinished, test } from "vitest";
import type { Db } from "../src/server/db/client.ts";
import { getProfile } from "../src/server/services/profile.ts";
import { startApp, type TestApp } from "./helpers.ts";

const count = async (db: Db, table: string) =>
  Number((await db.$client.query<{ n: string }>(`select count(*) as n from "${table}"`)).rows[0]?.n);
const counts = async ({ db }: TestApp) =>
  Object.fromEntries(await Promise.all(["user", "account", "profile", "targets"].map(async (table) => [table, await count(db, table)])));

const NONE = { user: 0, account: 0, profile: 0, targets: 0 };
const ONE = { user: 1, account: 1, profile: 1, targets: 17 };

/** Google'dan dönen kişiyi Better Auth'un yazdığı yer. */
async function openAccount(app: TestApp, subject: string, email = `${subject}@ornek.test`) {
  const { internalAdapter } = await app.auth.$context;
  const { user } = await internalAdapter.createOAuthUser(
    { name: "Deniz", email, emailVerified: true },
    { providerId: "google", accountId: subject },
  );
  return user;
}

test("hesap, profili ve hazır hedefleriyle birlikte açılır", async () => {
  const app = await startApp();
  const user = await openAccount(app, "101");
  expect(await counts(app)).toEqual(ONE);
  expect(await getProfile({ db: app.db, userId: user.id })).toMatchObject({ time_zone: "Europe/Istanbul", day_start: "04:00", weight_kg: null });
});

test("başlangıç satırları yazılamazsa kullanıcı da oluşmaz; sonraki deneme hesabı açar", async () => {
  const app = await startApp();
  await app.db.$client.query("alter table targets add constraint patla check (nutrient_key <> 'iron') not valid");
  const repair = () => app.db.$client.query("alter table targets drop constraint if exists patla");
  onTestFinished(async () => void (await repair()));
  await expect(openAccount(app, "101")).rejects.toThrow();
  expect(await counts(app)).toEqual(NONE);
  await repair();
  await openAccount(app, "101");
  expect(await counts(app)).toEqual(ONE);
});
