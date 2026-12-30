/**
 * Yayının yerelde provası: `pnpm prova`. Dockerfile'dan derlenen imajı ayrı bir PostgreSQL 18 ile, yayındaki ayarlarla
 * çalıştırıp dener; her deneme tek satır yazar. `pnpm prova 3 6` yalnızca o denemeleri koşar. Testlerin parçası değildir.
 *
 * Bütün değerler sahtedir ve burada üretilir, dosyaya yazılmaz. Hiçbir deneme Railway'e gitmez.
 */
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { Client } from "pg";
import { createAuth } from "../src/server/auth/auth.ts";
import { loadConfig } from "../src/server/config.ts";
import { user } from "../src/server/db/auth-schema.ts";
import { openPool, writeTransaction } from "../src/server/db/client.ts";
import { LIMITS } from "../src/server/http/limits.ts";
import { createEntries } from "../src/server/services/entries.ts";
import { startUser } from "../src/server/services/new-user.ts";
import { openSession } from "../tests/session.ts";
import { settle } from "../tests/settled.ts";
import { buildImage, cleanUp, docker, IMAGE, openNetwork, PREFIX, type RunningContainer, startContainer } from "./docker.ts";

const random = (length: number) => randomBytes(length).toString("hex");
const PASSWORD = random(16);
const APP_URL = "https://beslenme-provasi.example";
const PERSON = { id: `prova-${random(4)}`, email: `${random(6)}@example.com` };
/** Yayındaki zorunlu değişkenler, veritabanı adresi dışında. */
const VALUES = {
  APP_URL,
  BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
  CONTROLLER_NAME: `Prova İşletmesi ${random(4)}`,
  CONTACT_EMAIL: `${random(6)}@example.com`,
};
/** Günlüğe düşmemesi gerekenler; denemeler kendi ürettiklerini ekler. Site adresi gizli değildir, açılış satırında yazar. */
const SECRETS = [PASSWORD, PERSON.email, ...Object.entries(VALUES).flatMap(([name, value]) => (name === "APP_URL" ? [] : [value]))];

const MIGRATIONS = readdirSync(new URL("../drizzle", import.meta.url)).filter((file) => file.endsWith(".sql")).length;
const HEALTHY_MS = 30_000;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function check(holds: boolean, otherwise: string): asserts holds {
  if (!holds) throw new Error(otherwise);
}
async function until(what: string, ms: number, done: () => Promise<boolean>) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await done()) return;
  throw new Error(`${ms / 1000} saniyede olmadı: ${what}`);
}

let databases = 0;
/** Sitenin gördüğü ve bu bilgisayardan görülen adresiyle bir Postgres sunucusu. */
async function startPostgres(name: string, options: { options?: string[]; command?: string[] } = {}) {
  const container = await startContainer(name, { image: "postgres:18", port: 5432, env: { POSTGRES_PASSWORD: PASSWORD }, ...options });
  const address = (host: string, database: string) => `postgres://postgres:${PASSWORD}@${host}/${database}`;
  const query = async <Row extends object>(database: string, text: string) => {
    const client = new Client({ connectionString: address(`127.0.0.1:${container.port}`, database), connectionTimeoutMillis: 3_000 });
    // Sunucu yeniden başlarken kopan bağlantı süreci kapatmasın.
    client.on("error", () => {});
    try {
      await client.connect();
      return (await client.query<Row>(text)).rows;
    } finally {
      await client.end().catch(() => {});
    }
  };
  const ready = () => until("Postgres açılması", HEALTHY_MS, () => query("postgres", "select 1").then(() => true, () => false));
  await ready();
  return {
    ...container,
    query,
    ready,
    inside: (database: string) => address(`${container.id}:5432`, database),
    outside: (database: string) => address(`127.0.0.1:${container.port}`, database),
    async create() {
      const database = `prova_${++databases}`;
      await query("postgres", `create database ${database}`);
      return database;
    },
  };
}
type Postgres = Awaited<ReturnType<typeof startPostgres>>;

type Site = RunningContainer & { get: (path: string, headers?: Record<string, string>) => Promise<Response>; health: () => Promise<number> };
let sites = 0;
/** Süren denemenin kapları: deneme yarıda kalırsa bunlar da kapatılır. */
const running = new Set<Site>();
const startSite = async (databaseUrl: string, options?: string[]): Promise<Site> => {
  const container = await startContainer(`site-${++sites}`, { image: IMAGE, port: 3000, env: { ...VALUES, DATABASE_URL: databaseUrl }, options });
  const get = (path: string, headers = {}) => fetch(`http://127.0.0.1:${container.port}${path}`, { headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
  const site = { ...container, get, health: () => get("/health").then(({ status }) => status, () => 0) };
  running.add(site);
  return site;
};
const healthy = (site: Site) => until("/health 200", HEALTHY_MS, async () => (await site.health()) === 200);

/** Günlüğü olan bir kişi ve onun tarayıcı çerezi. */
async function addPerson(postgres: Postgres, database: string) {
  const databaseUrl = postgres.outside(database);
  const db = openPool(databaseUrl, { max: 2 });
  try {
    const me = { db, userId: PERSON.id };
    await writeTransaction(db, async (tx) => {
      await tx.insert(user).values({ ...PERSON, name: "" });
      await startUser(tx, PERSON.id);
    });
    await settle(me);
    const entry = { eaten_at: new Date().toISOString(), meal: "lunch", name: "Prova çorbası", source: "label", confidence: "high", nutrients: { energy: 180, protein: 9 } } as const;
    await createEntries(me, { actor: "manual" }, { entries: [entry, entry, entry] });
    const cookie = await openSession(createAuth({ config: loadConfig({ ...VALUES, DATABASE_URL: databaseUrl }), db }), VALUES.BETTER_AUTH_SECRET, PERSON.id);
    return `${cookie.name}=${cookie.value}`;
  } finally {
    await db.$client.end();
  }
}
const readEntries = async (site: Site, cookie: string) => {
  const response = await site.get("/api/entries", { cookie });
  return { status: response.status, body: await response.text() };
};
const migrated = async (postgres: Postgres, database: string) => {
  const [row] = await postgres.query<{ migrations: number; nutrients: number }>(
    database,
    "select (select count(*)::int from drizzle.__drizzle_migrations) as migrations, (select count(*)::int from nutrients) as nutrients",
  );
  check(row?.migrations === MIGRATIONS && row.nutrients === 24, `göç ${row?.migrations}/${MIGRATIONS}, besin ${row?.nutrients}/24`);
};

/** Hesap açacak kişi; parolası da günlüklerde aranır. */
function newcomer() {
  const person = { email: `${random(6)}@example.com`, password: random(8) };
  SECRETS.push(person.email, person.password);
  return person;
}
/** Tarayıcının hesap uçlarına yolladığı istek; yanıtın kodu ve verdiği çerezler. */
async function send(site: Site, path: string, body: object, cookie = "") {
  const headers = { "content-type": "application/json", origin: APP_URL, "x-real-ip": "203.0.113.9", cookie };
  const response = await fetch(`http://127.0.0.1:${site.port}/api/auth/${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  await response.arrayBuffer();
  return { status: response.status, cookie: response.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") };
}

/** Kapların günlükleri; en sonda hepsinde gizli değer aranır. */
const logs: { from: string; text: string }[] = [];
async function closeSites() {
  for (const site of running) {
    running.delete(site);
    logs.push({ from: site.id, text: await site.logs() });
    await site.remove();
  }
}

type Trial = { name: string; run: (postgres: Postgres) => Promise<string> };
const TRIALS: Trial[] = [
  {
    name: "Boş veritabanıyla açılış",
    async run(postgres) {
      const database = await postgres.create();
      const site = await startSite(postgres.inside(database));
      await healthy(site);
      await migrated(postgres, database);
      const uid = /^Uid:\s+(\d+)/m.exec(await site.exec("cat", "/proc/1/status"))?.[1];
      check(uid !== undefined && uid !== "0", `süreç ${uid} numaralı kullanıcıyla çalışıyor`);
      const [root, landing, page, notice] = [await site.get("/"), await site.get("/tr"), await site.get("/app"), await site.get("/privacy")];
      check(root.status === 302 && root.headers.get("location") === "/tr", `ana adres ${root.status}`);
      check([landing, page, notice].every(({ status }) => status === 200), `karşılama ${landing.status}, uygulama ${page.status}, gizlilik ${notice.status}`);
      check((await notice.text()).includes(VALUES.CONTROLLER_NAME), "gizlilik sayfasında veri sorumlusu yok");
      return `${MIGRATIONS} göç, /health 200, kullanıcı ${uid}`;
    },
  },
  {
    name: "Eksik değişken",
    async run(postgres) {
      const all: Record<string, string> = { ...VALUES, DATABASE_URL: postgres.inside("postgres") };
      for (const missing of Object.keys(all)) {
        const env = Object.fromEntries(Object.entries(all).filter(([name]) => name !== missing));
        const { code, out } = await docker(["run", "--rm", "--name", `${PREFIX}eksik`, "--label", "follow.prova=1", ...Object.keys(env).flatMap((name) => ["--env", name]), IMAGE], { env, timeout: 30_000 });
        check(code === 1, `${missing} yokken çıkış kodu ${code}`);
        const named = [...Object.keys(all)].filter((name) => new RegExp(`^\\s+${name}:`, "m").test(out));
        check(named.join() === missing, `${missing} yokken ileti şunları yazdı: ${named.join() || "hiçbiri"}`);
        check(!Object.values(env).some((value) => out.includes(value)), `${missing} yokken günlüğe bir değer düştü`);
      }
      return `${Object.keys(all).length} değişkenin her birinde kapandı, yalnızca adını yazdı`;
    },
  },
  {
    name: "İki süreç aynı anda",
    async run(postgres) {
      const database = await postgres.create();
      const both = await Promise.all([startSite(postgres.inside(database)), startSite(postgres.inside(database))]);
      await Promise.all(both.map(healthy));
      await migrated(postgres, database);
      return "göç bir kez koştu, ikisi de ayakta";
    },
  },
  {
    name: "Yeniden yayın",
    async run(postgres) {
      const database = await postgres.create();
      const before = await startSite(postgres.inside(database));
      await healthy(before);
      const cookie = await addPerson(postgres, database);
      // Railway'deki gibi: yenisi ayağa kalkar, sonra eskisi SIGTERM alır.
      const after = await startSite(postgres.inside(database));
      await healthy(after);
      const lock = new Client({ connectionString: postgres.outside(database) });
      // Deneme yarıda kalırsa Postgres'le birlikte kopar; süreci kapatmasın.
      lock.on("error", () => {});
      await lock.connect();
      await lock.query("begin; lock table entries in access exclusive mode");
      const pending = readEntries(before, cookie).catch(() => ({ status: "bağlantısı kesildi", body: "" }));
      await until("isteğin kilitte beklemesi", 5_000, async () => {
        const [row] = await postgres.query<{ n: number }>(database, "select count(*)::int as n from pg_locks where not granted");
        return row!.n > 0;
      });
      await before.signal("SIGTERM");
      const closed = before.exitCode();
      // Kapanışın üç saniyelik süresi dolduktan sonra bile süren istek kesilmez.
      await wait(4_000);
      check((await before.health()) === 0, "kapanan süreç yeni istek aldı");
      check((await after.health()) === 200, "yeni süreç karşılamıyor");
      await lock.query("rollback");
      await lock.end();
      const { status, body } = await pending;
      check(status === 200 && body.includes("Prova çorbası"), `süren isteğin sonucu: ${status}`);
      check((await closed) === 0, `eski süreç ${await closed} koduyla kapandı`);
      check((await readEntries(after, cookie)).body === body, "yeni süreç aynı yanıtı vermedi");
      return "4 saniye süren istek bitti, eski süreç 0 ile kapandı, oturum yenisinde sürüyor";
    },
  },
  {
    name: "Postgres yeniden başlar",
    async run(postgres) {
      const database = await postgres.create();
      const site = await startSite(postgres.inside(database));
      await healthy(site);
      const cookie = await addPerson(postgres, database);
      const started = await site.startedAt();
      const seen = new Set<number>();
      const restarted = postgres.restart();
      await until("/health düşmesi", 15_000, async () => seen.add(await site.health()).has(503));
      await restarted;
      const from = Date.now();
      await healthy(site);
      const seconds = ((Date.now() - from) / 1000).toFixed(1);
      await postgres.ready();
      check((await readEntries(site, cookie)).status === 200, "kayıtlar okunamıyor");
      check((await site.startedAt()) === started, "site de yeniden başladı");
      return `/health 503'e düştü, Postgres dönünce ${seconds} saniyede toparlandı, site kapanmadı`;
    },
  },
  {
    name: "Sertifikasını kendi imzalamış Postgres",
    async run() {
      // Railway'in imajı gibi: kendi kökünden imzalı, `localhost` adına kesilmiş sertifika; şifresiz bağlantı da açıktır.
      const setup = [
        "set -e; mkdir -p /sertifika; cd /sertifika",
        'openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout root.key -out root.crt -subj "/CN=root-ca" 2>/dev/null',
        'openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=localhost" 2>/dev/null',
        'printf "subjectAltName=DNS:localhost" > ext; openssl x509 -req -in server.csr -CA root.crt -CAkey root.key -CAcreateserial -days 2 -extfile ext -out server.crt 2>/dev/null',
        "chown postgres server.key; chmod 600 server.key",
        "exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/sertifika/server.crt -c ssl_key_file=/sertifika/server.key",
      ].join("\n");
      const secure = await startPostgres("postgres-tls", { options: ["--entrypoint", "bash"], command: ["-c", setup] });
      const root = await secure.exec("cat", "/sertifika/root.crt");
      const results: string[] = [];
      /** Site açıldıysa bağlantısı şifreli mi; açılmadıysa hatanın kodu. */
      const connect = async (query: string) => {
        const database = await secure.create();
        // Dosya kaba komutla yazılır; değeri gizli değildir.
        const site = await startContainer(`site-${++sites}`, {
          image: IMAGE,
          port: 3000,
          env: { ...VALUES, DATABASE_URL: secure.inside(database) + query, KOK_SERTIFIKA: root },
          command: ["sh", "-c", 'printf "%s\\n" "$KOK_SERTIFIKA" > /tmp/kok.crt; exec node --enable-source-maps dist/server/main.js'],
        });
        const health = () => fetch(`http://127.0.0.1:${site.port}/health`).then(({ status }) => status, () => 0);
        let answer: string | undefined;
        await until("açılması ya da hata vermesi", HEALTHY_MS, async () => {
          if ((await health()) === 200) {
            const [row] = await secure.query<{ ssl: boolean }>(database, "select bool_and(ssl) as ssl from pg_stat_ssl join pg_stat_activity using (pid) where application_name = 'follow'");
            answer = row?.ssl ? "şifreli" : "şifresiz";
          } else answer = /"event":"startup_failed".*?"code":"([A-Z_\d]+)"/.exec(await site.logs())?.[1];
          return answer !== undefined;
        });
        logs.push({ from: site.id, text: await site.logs() });
        await site.remove();
        return answer!;
      };
      for (const [query, expected] of [
        ["", /^şifresiz$/],
        ["?sslmode=require", /SELF_SIGNED|UNABLE_TO/],
        ["?uselibpqcompat=true&sslmode=verify-ca&sslrootcert=/tmp/kok.crt", /^şifreli$/],
      ] as const) {
        const answer = await connect(query);
        check(expected.test(answer), `"${query || "seçeneksiz"}" ile ${answer}`);
        results.push(`${query.replace("?", "") || "seçeneksiz"}: ${answer}`);
      }
      await secure.remove();
      return results.join("; ");
    },
  },
  {
    name: "Yedek ve geri yükleme",
    async run(postgres) {
      const database = await postgres.create();
      const first = await startSite(postgres.inside(database));
      await healthy(first);
      const cookie = await addPerson(postgres, database);
      const before = await readEntries(first, cookie);
      const count = async (name: string) => {
        const tables = await postgres.query<{ t: string }>(name, "select quote_ident(schemaname) || '.' || quote_ident(tablename) as t from pg_tables where schemaname in ('public', 'drizzle') order by 1");
        const rows = await postgres.query<{ t: string; n: number }>(name, tables.map(({ t }) => `select '${t}' as t, count(*)::int as n from ${t}`).join(" union all ") + " order by 1");
        return rows.map(({ t, n }) => `${t} ${n}`);
      };
      const rows = await count(database);
      const restored = await postgres.create();
      await postgres.exec("sh", "-c", `pg_dump -U postgres -Fc ${database} | pg_restore -U postgres --exit-on-error -d ${restored}`);
      check((await count(restored)).join() === rows.join(), "satır sayıları tutmuyor");
      const second = await startSite(postgres.inside(restored));
      await healthy(second);
      const after = await readEntries(second, cookie);
      check(after.status === 200 && after.body === before.body, `eski oturum geri yüklenen veritabanında ${after.status} aldı`);
      check((await count(restored)).join() === rows.join(), "açılış satır sayılarını değiştirdi");
      return `${rows.length} tablonun satır sayısı aynı, eski çerezle aynı kayıtlar okundu`;
    },
  },
  {
    name: "x-real-ip ile giriş sınırı",
    async run(postgres) {
      const site = await startSite(postgres.inside(await postgres.create()));
      await healthy(site);
      const signIn = async (headers: Record<string, string>) => {
        const response = await fetch(`http://127.0.0.1:${site.port}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: APP_URL, ...headers },
          // E-postası yok: parolaya bakılmaz, sınıra kadar 400 alır.
          body: "{}",
        });
        await response.arrayBuffer();
        return response.status;
      };
      const { max } = LIMITS.signIn;
      const fill = async (headers: Record<string, string>) => {
        const statuses = [];
        for (let index = 0; index <= max; index++) statuses.push(await signIn(headers));
        check(statuses.slice(0, max).every((status) => status === 400) && statuses[max] === 429, `${JSON.stringify(headers)}: ${statuses.indexOf(429)}. istekte 429, ilk yanıt ${statuses[0]}`);
      };
      await fill({ "x-real-ip": "203.0.113.7" });
      check((await signIn({ "x-real-ip": "203.0.113.8" })) === 400, "komşu adres de sınıra takıldı");
      check((await signIn({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })) === 429, "x-forwarded-for sınırı aştırdı");
      // Başlık yoksa bağlantının adresi sayılır: yayında bu, herkes için aynı vekil sunucudur.
      await fill({});
      check((await signIn({ "x-forwarded-for": "198.51.100.2" })) === 429, "başlıksız istek x-forwarded-for ile sınırı aştı");
      check((await signIn({ "x-real-ip": "203.0.113.8" })) === 400, "başlıksız istekler başlıklıların hakkını yedi");
      return `adres başına ${max} giriş, ${max + 1}. istek 429; başlıksız istekler tek adres sayıldı`;
    },
  },
  {
    name: "Hesap açma ve giriş",
    async run(postgres) {
      const site = await startSite(postgres.inside(await postgres.create()));
      await healthy(site);
      const { email, password } = newcomer();
      const opened = await send(site, "sign-up/email", { email, password });
      check(opened.status === 200 && opened.cookie !== "", `hesap açma ${opened.status}`);
      const start = await site.get("/api/start", { cookie: opened.cookie });
      check(start.status === 200, `açılan oturumla ilk açılış ${start.status}`);
      check((await send(site, "sign-out", {}, opened.cookie)).status === 200, "çıkış yapılamadı");
      check((await site.get("/api/start", { cookie: opened.cookie })).status === 401, "çıkıştan sonra oturum sürüyor");
      check((await send(site, "sign-in/email", { email, password: random(8) })).status === 401, "yanlış parola kabul edildi");
      const entered = await send(site, "sign-in/email", { email: email.toUpperCase(), password });
      check((await site.get("/api/start", { cookie: entered.cookie })).status === 200, `giriş ${entered.status}`);
      check((await send(site, "sign-up/email", { email, password })).status === 409, "aynı e-postayla ikinci hesap açıldı");
      return "hesap açıldı, çıkıldı, yeniden girildi; yanlış parola ve ikinci hesap reddedildi";
    },
  },
  {
    name: "Parola bağlantısı komutu",
    async run(postgres) {
      const site = await startSite(postgres.inside(await postgres.create()));
      await healthy(site);
      const { email, password } = newcomer();
      const { cookie } = await send(site, "sign-up/email", { email, password });
      // README'deki komut; ayarlarını kabın kendi değişkenlerinden okur.
      const output = await site.exec("node", "/app/dist/server/new-password-link.js", email);
      const code = new RegExp(`^${APP_URL}/app/reset-password#([\\w-]{43})$`, "m").exec(output)?.[1];
      check(code !== undefined, "komut bağlantı yazmadı");
      const new_password = random(8);
      SECRETS.push(code, new_password);
      const changed = await send(site, "new-password", { code, new_password });
      check(changed.status === 200 && (await site.get("/api/start", { cookie: changed.cookie })).status === 200, `yeni parola ${changed.status}`);
      check((await site.get("/api/start", { cookie })).status === 401, "eski oturum sürüyor");
      check((await send(site, "new-password", { code, new_password })).status === 400, "bağlantı ikinci kez geçti");
      check((await send(site, "sign-in/email", { email, password })).status === 401, "eski parola hâlâ geçiyor");
      return "komut imajın içinde çalıştı, bağlantı bir kez geçti, eski oturum ve parola kapandı";
    },
  },
];

const asked = process.argv.slice(2).map(Number);
if (asked.some((number) => !TRIALS[number - 1])) throw new Error(`Kullanımı: pnpm prova, ya da 1 ile ${TRIALS.length} arası numaralarla: pnpm prova 3 6`);

let failures = 0;
const report = (name: string, problem: string | undefined, detail = "") => {
  if (problem !== undefined) failures++;
  console.log(`${name}: ${problem === undefined ? "geçti" : `KALDI, ${problem}`}${detail && `. ${detail}`}`);
};
// Ctrl+C de kapları kaldırır.
process.once("SIGINT", () => void cleanUp().finally(() => process.exit(130)));

await cleanUp();
try {
  console.log("İmaj derleniyor; ilki birkaç dakika sürer.");
  await buildImage();
  await openNetwork();
  const postgres = await startPostgres("postgres");
  for (const [index, { name, run }] of TRIALS.entries()) {
    if (asked.length > 0 && !asked.includes(index + 1)) continue;
    const start = Date.now();
    try {
      const detail = await run(postgres);
      report(`${index + 1}. ${name}`, undefined, `${detail} (${Math.round((Date.now() - start) / 1000)} sn)`);
    } catch (error) {
      report(`${index + 1}. ${name}`, (error as Error).message);
    } finally {
      await closeSites();
    }
  }
  const leaked = logs.filter(({ text }) => SECRETS.some((secret) => text.includes(secret)));
  report("Günlüklerde gizli değer ve e-posta", leaked.length > 0 ? `${leaked.map(({ from }) => from).join(", ")} günlüğünde var` : undefined, `${logs.length} günlük tarandı`);
} finally {
  await cleanUp();
}
process.exitCode = failures > 0 ? 1 : 0;
