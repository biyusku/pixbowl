/**
 * Siteyi yerelde, Google olmadan ve dolu görmek için: `pnpm sample`. Örnek bir hesap açar, bugüne kayıtlar yazar ve o
 * hesabın oturumunu tarayıcıya veren tek kullanımlık bir bağlantı yazdırır. Başka hesapların kayıtlarına dokunmaz.
 *
 * Çerezler bağlantı noktasına değil ada bağlıdır: bağlantıyı bu betik kendi noktasında açar, sunucuda bunun için bir uç yoktur.
 */
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createAuth } from "../src/server/auth/auth.ts";
import { loadConfig } from "../src/server/config.ts";
import { user } from "../src/server/db/auth-schema.ts";
import { prepareDatabase, writeTransaction } from "../src/server/db/client.ts";
import { listEntries } from "../src/server/services/entries.ts";
import { getMeta } from "../src/server/services/meta.ts";
import { startUser } from "../src/server/services/new-user.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { openSession } from "../tests/session.ts";
import { settle } from "../tests/settled.ts";
import { addSampleDay } from "./sample-data.ts";

const SAMPLE = { id: "ornek-hesap", name: "Örnek Hesap", email: "ornek@example.com" };

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ...env } = process.env;
// Google'a gidilmez; değerleri henüz alınmamış olabilir.
const config = loadConfig({ ...env, GOOGLE_CLIENT_ID: GOOGLE_CLIENT_ID || "yok", GOOGLE_CLIENT_SECRET: GOOGLE_CLIENT_SECRET || "yok" });
if (new URL(config.appUrl).hostname !== "localhost") throw new Error("Örnek hesap yalnızca yerelde açılır: APP_URL localhost olmalı");

await prepareDatabase(config.databaseUrl);
const claude = asClaude({ databaseUrl: config.databaseUrl, userId: SAMPLE.id });
const { db } = claude.me;
try {
  await writeTransaction(db, async (tx) => {
    const created = await tx.insert(user).values(SAMPLE).onConflictDoNothing().returning({ id: user.id });
    if (created.length > 0) await startUser(tx, SAMPLE.id);
  });
  await settle(claude.me);
  if ((await listEntries(claude.me, { include_deleted: true })).total === 0) {
    const { today } = await getMeta(claude.me, new Date());
    await addSampleDay(claude, today);
    console.log(`Örnek kayıtlar ${today} gününe yazıldı.`);
  }

  const cookie = await openSession(createAuth({ config, db }), config.secret, SAMPLE.id);
  const path = `/${randomUUID()}`;
  const door = createServer((request, response) => {
    if (request.url !== path) return void response.writeHead(404).end();
    response.writeHead(302, { location: config.appUrl, "set-cookie": `${cookie.name}=${cookie.value}; Path=/; HttpOnly; SameSite=Lax`, connection: "close" });
    response.end(() => door.close());
  }).listen(0, "localhost");
  await once(door, "listening");
  console.log(`Örnek hesapla girmek için tarayıcıda aç (bir kez çalışır): http://localhost:${(door.address() as AddressInfo).port}${path}`);
  await once(door, "close");
} finally {
  await claude.close();
}
