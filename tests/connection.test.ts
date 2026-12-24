/** Veritabanı bağlantısı kopar ve geri gelir: sunucu yeniden başlatılmadan toparlanmalıdır. */
import { connect, createServer, type Socket } from "node:net";
import { sql } from "drizzle-orm";
import { expect, onTestFinished, test, vi } from "vitest";
import { createApp } from "../src/server/http/app.ts";
import { type Db, openPool, prepareDatabase, writeTransaction } from "../src/server/db/client.ts";
import { user } from "../src/server/db/auth-schema.ts";
import { createEntries, listEntries } from "../src/server/services/entries.ts";
import { addUser, openTestDatabase } from "./database.ts";
import { startApp } from "./helpers.ts";
import { freeEntry } from "./services/helpers.ts";

const claude = { actor: "claude" } as const;

/** Postgres'in önünde, kesilip yeniden açılabilen bir ara sunucu. */
async function startProxy(target: URL) {
  const sockets = new Set<Socket>();
  let open = true;
  const server = createServer((client) => {
    if (!open) return void client.destroy();
    const upstream = connect(Number(target.port), target.hostname);
    for (const [socket, other] of [[client, upstream], [upstream, client]] as const) {
      sockets.add(socket);
      socket.pipe(other);
      socket.on("error", () => {});
      socket.on("close", () => {
        sockets.delete(socket);
        other.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = new URL(target);
  url.port = String(typeof address === "object" && address ? address.port : 0);
  return {
    url: url.href,
    cut() {
      open = false;
      for (const socket of sockets) socket.destroy();
    },
    restore: () => void (open = true),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function openBehindProxy(max = 3) {
  const direct = await openTestDatabase();
  const proxy = await startProxy(new URL(direct.$client.options.connectionString as string));
  const db = openPool(proxy.url, { max });
  const logged: string[] = [];
  const log = vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.map(String).join(" ")));
  onTestFinished(async () => {
    log.mockRestore();
    await db.$client.end();
    proxy.cut();
    await proxy.close();
  });
  return { direct, proxy, db, logged };
}

const inUse = ({ $client }: Db) => $client.totalCount - $client.idleCount;

test("veritabanı gidince /health hata verir, süreç ayakta kalır; geri gelince yeniden başlatmadan çalışır", async () => {
  const { proxy, db, logged } = await openBehindProxy();
  const base = await startApp();
  const app = createApp({ config: base.config, auth: base.auth, db });
  const health = async () => {
    const response = await app.request("/health");
    return [response.status, ((await response.json()) as { status: string }).status];
  };
  expect(await health()).toEqual([200, "ok"]);
  proxy.cut();
  // Havuzdaki bağlantı sayısından çok deneme: kopan her bağlantı bırakılmasa havuz tükenirdi.
  for (let attempt = 0; attempt < 5; attempt += 1) expect(await health()).toEqual([503, "database_unreachable"]);
  proxy.restore();
  expect(await health()).toEqual([200, "ok"]);
  const secret = new URL(proxy.url);
  expect(logged.join("\n")).toContain("database_unreachable");
  for (const part of [proxy.url, secret.password + "@", secret.pathname.slice(1), secret.port]) expect(logged.join("\n")).not.toContain(part);
});

test("işlemin başında ve ortasında kopan bağlantı iz bırakmaz, havuzu tüketmez", async () => {
  const { proxy, db, direct } = await openBehindProxy();
  const me = await addUser(db, "ben");
  await createEntries(me, claude, { entries: [freeEntry()] });
  const add = () => createEntries(me, { ...claude, client_request_id: "istek-1" }, { entries: [freeEntry(), freeEntry()] });

  // Ortasında: ilk yazma sorgusu gittikten sonra kesilir.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const connected = db.$client.connect.bind(db.$client);
    const spy = vi.spyOn(db.$client, "connect").mockImplementation((async () => {
      const client = await (connected as () => Promise<any>)();
      const query = client.query.bind(client);
      client.query = async (...args: any[]) => {
        const text = String(args[0]?.text ?? args[0]);
        const result = query(...args);
        if (text.startsWith("insert into \"entries\"")) proxy.cut();
        return result;
      };
      return client;
    }) as never);
    await expect(add()).rejects.toThrow();
    spy.mockRestore();
    expect(inUse(db)).toBe(0);
    // Başında: bağlantı hiç kurulamaz.
    await expect(add()).rejects.toThrow();
    expect(inUse(db)).toBe(0);
    proxy.restore();
  }
  expect((await listEntries({ db: direct, userId: "ben" })).total).toBe(1);
  expect((await add()).entries).toHaveLength(2);
  expect((await listEntries(me)).total).toBe(3);
});

test("süresi dolan işlemin bağlantısı atılır: sonraki yazma yarım kalan işlemin içine düşmez", async () => {
  const { db, direct } = await openBehindProxy(1);
  // İstemci vazgeçer ama sorgu sunucuda sürer; `rollback` da sırada beklerken vazgeçilir. İşlem bağlantıda açık kalmıştır.
  db.$client.options.query_timeout = 200;
  await expect(writeTransaction(db, (tx) => tx.execute(sql`select pg_sleep(0.8)`))).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 600));
  await db.insert(user).values({ id: "yeni", name: "Yeni", email: "yeni@ornek.test" });
  expect((await direct.select().from(user)).map(({ id }) => id)).toEqual(["yeni"]);
});

test("boştaki bağlantıyı sunucu kapatınca sıradaki istek yenisini açar", async () => {
  const { db, direct } = await openBehindProxy();
  await db.select().from(user);
  await direct.$client.query("select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()");
  await vi.waitFor(() => expect(db.$client.totalCount).toBe(0));
  expect(await db.select().from(user)).toEqual([]);
});

test("açılışta veritabanına ulaşılamazsa hata çabuk gelir ve adresi taşımaz", async () => {
  const { proxy } = await openBehindProxy();
  proxy.cut();
  const error = await prepareDatabase(proxy.url).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  expect(String(error)).not.toContain(new URL(proxy.url).password + "@");
});
