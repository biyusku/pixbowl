/**
 * Siteyi yerelde dolu görmek için. `pnpm sample` bugüne kayıtları yazılmış örnek bir hesap açar; `pnpm sample yeni`
 * ise az önce açılmış, ilk açılışı bekleyen bir hesap verir ve onu her çalıştırmada sıfırdan açar. İkisi de hesabın
 * oturumunu tarayıcıya veren tek kullanımlık bir bağlantı ve her çalıştırmada değişen bir parola yazdırır. Başka hesaplara dokunmaz.
 *
 * Çerezler bağlantı noktasına değil ada bağlıdır: bağlantıyı bu betik kendi noktasında açar, sunucuda bunun için bir uç yoktur.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { createAuth } from "../src/server/auth/auth.ts";
import { deleteAccount } from "../src/server/auth/delete-account.ts";
import { CREDENTIAL } from "../src/server/auth/own-password.ts";
import { loadConfig } from "../src/server/config.ts";
import { account, user } from "../src/server/db/auth-schema.ts";
import { prepareDatabase, writeTransaction } from "../src/server/db/client.ts";
import { listEntries } from "../src/server/services/entries.ts";
import { getMeta } from "../src/server/services/meta.ts";
import { startUser } from "../src/server/services/new-user.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { openSession } from "../tests/session.ts";
import { settle } from "../tests/settled.ts";
import { addSampleDay } from "./sample-data.ts";

const READY = { id: "ornek-hesap", email: "ornek@example.com" };
const NEWCOMER = { id: "ornek-yeni", email: "yeni@example.com" };

const [asked, ...rest] = process.argv.slice(2);
if (rest.length > 0 || (asked !== undefined && asked !== "yeni")) throw new Error("Kullanımı: pnpm sample ya da pnpm sample yeni");
const isNew = asked === "yeni";
const sample = isNew ? NEWCOMER : READY;

const config = loadConfig(process.env);
if (new URL(config.appUrl).hostname !== "localhost") throw new Error("Örnek hesap yalnızca yerelde açılır: APP_URL localhost olmalı");

await prepareDatabase(config.databaseUrl);
const claude = asClaude({ databaseUrl: config.databaseUrl, userId: sample.id });
const { db } = claude.me;
try {
  if (isNew && (await db.$count(user, eq(user.id, sample.id))) > 0) await deleteAccount(claude.me);
  const password = randomBytes(9).toString("base64url");
  const row = { id: `parola-${sample.id}`, accountId: sample.id, providerId: CREDENTIAL, userId: sample.id, password: await hashPassword(password), updatedAt: new Date() };
  await writeTransaction(db, async (tx) => {
    const created = await tx.insert(user).values({ ...sample, name: "" }).onConflictDoNothing().returning({ id: user.id });
    if (created.length > 0) await startUser(tx, sample.id);
    await tx.delete(account).where(and(eq(account.userId, sample.id), eq(account.providerId, CREDENTIAL)));
    await tx.insert(account).values(row);
  });
  if (!isNew) {
    await settle(claude.me);
    if ((await listEntries(claude.me, { include_deleted: true })).total === 0) {
      const { today } = await getMeta(claude.me, new Date());
      await addSampleDay(claude, today);
      console.log(`Örnek kayıtlar ${today} gününe yazıldı.`);
    }
  }

  const cookie = await openSession(createAuth({ config, db }), config.secret, sample.id);
  const path = `/${randomUUID()}`;
  const door = createServer((request, response) => {
    if (request.url !== path) return void response.writeHead(404).end();
    response.writeHead(302, { location: config.appUrl, "set-cookie": `${cookie.name}=${cookie.value}; Path=/; HttpOnly; SameSite=Lax`, connection: "close" });
    response.end(() => door.close());
  }).listen(0, "localhost");
  await once(door, "listening");
  console.log(`${sample.email}, parolası ${password}\nParola yazmadan girmek için tarayıcıda aç (bir kez çalışır): http://localhost:${(door.address() as AddressInfo).port}${path}`);
  await once(door, "close");
} finally {
  await claude.close();
}
