/**
 * Kalabalıkta hız: `pnpm kalabalik`. Yerel Postgres'te ayrı bir veritabanını 500 kişiyle doldurur, sitenin sayfalarını ve
 * Claude'un araçlarını ölçer, sonunda veritabanını siler. Uygulama üretimdekidir; istekler ağdan geçmeden verilir.
 *
 * Tarama sütunu Postgres'in kendi sayacıdır (`pg_stat_user_tables`), yabancı anahtarların tetiklediği sorguları da sayar.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Client } from "pg";
import { createAuth } from "../src/server/auth/auth.ts";
import { useConnection } from "../src/server/auth/connections.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import { loadConfig } from "../src/server/config.ts";
import { openPool, prepareDatabase } from "../src/server/db/client.ts";
import { createApp } from "../src/server/http/app.ts";
import { CAPACITY } from "../src/server/services/capacity.ts";
import { consentState } from "../src/server/services/consents.ts";
import { CONTROLLER } from "../tests/controller.ts";
import { createDatabase, databaseUrl, dropDatabase, onServer } from "../tests/postgres.ts";
import { openSession } from "../tests/session.ts";
import { CLIENT_ID, type Crowd, fillCrowd, fillToCapacity, personId } from "./crowd-data.ts";

const CROWD: Crowd = { people: 500, entries: 1_000, fullEntries: 5_000 };
const NAME = "follow_kalabalik";
const URL_OF_DATA = databaseUrl(NAME);
const APP_URL = "https://beslenme.test";
/** Herkesin parolası; her koşuda değişir. */
const PASSWORD = randomBytes(12).toString("hex");
/** Kimseye ait olmayan küçük tablolar; baştan sona okunmaları olağandır. */
const SHARED = ["nutrients", "jwks", "oauth_client", "oauth_resource", "oauth_client_resource"];

const print = (line: string) => void process.stdout.write(`${line}\n`);
// Uygulama her isteği günlüğe yazar; tablo onların arasında kaybolmasın.
console.log = () => {};

const config = loadConfig({
  APP_URL, DATABASE_URL: URL_OF_DATA, BETTER_AUTH_SECRET: randomBytes(32).toString("base64"), ...CONTROLLER,
});

/** Yeni süreç gibi: boş havuz, sıfır sayaç. */
async function openApp() {
  const db = openPool(URL_OF_DATA);
  const auth = createAuth({ config, db });
  await auth.$context;
  const app = createApp({ config, auth, db });
  return { db, auth, fetch: async (path: string, init: RequestInit) => app.fetch(new Request(`${APP_URL}${path}`, init)) };
}
type App = Awaited<ReturnType<typeof openApp>>;
type Person = { id: string; email: string; cookie: string; token: string };

async function meet(app: App, { id, email }: Pick<Person, "id" | "email">): Promise<Person> {
  const { name, value } = await openSession(app.auth, config.secret, id);
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: `${APP_URL}/api/auth`, aud: config.mcpUrl, azp: CLIENT_ID, sub: id, scope: "nutrition:read nutrition:write", iat: now, exp: now + 3600 };
  const { token } = await app.auth.api.signJWT({ body: { payload } });
  return { id, email, cookie: `${name}=${value}`, token };
}

async function site<Body>(app: App, person: Person, path: string, method = "GET", body?: object): Promise<Body> {
  const headers = { cookie: person.cookie, origin: APP_URL, ...shownAccount(person.email), ...(body && { "content-type": "application/json" }) };
  const response = await app.fetch(`/api${path}`, { method, headers, body: body && JSON.stringify(body) });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return (await response.json()) as Body;
}

async function tool(app: App, person: Person, name: string, args: object) {
  const response = await app.fetch("/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${person.token}`, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const text = await response.text();
  if (!response.ok || !text.includes('"result"') || text.includes('"isError":true')) throw new Error(`${name}: ${response.status} ${text.slice(0, 300)}`);
}

const today = new Date(Date.now() - 4 * 3600_000 + 3 * 3600_000).toISOString().slice(0, 10);
type Visit = (app: App, person: Person) => Promise<unknown>;

/** Sayfaların açılırken attığı isteklerin aynısı, aynı sırayla. */
const PAGES: Record<string, Visit> = {
  "Bugün": (app, me) =>
    Promise.all([site(app, me, "/meta"), site(app, me, `/summary?period=day&date=${today}`), site(app, me, `/entries?date_from=${today}&date_to=${today}&limit=200`)]),
  "Hafta": async (app, me) => {
    const [, week] = await Promise.all([site(app, me, "/meta"), site<{ date_from: string; date_to: string }>(app, me, "/summary?period=week")]);
    await site(app, me, `/series?date_from=${week.date_from}&date_to=${week.date_to}`);
  },
  "Geçmiş": (app, me) => Promise.all([site(app, me, "/meta"), site(app, me, "/changes?limit=50")]),
  "Hedefler": (app, me) => Promise.all([site(app, me, "/targets"), site(app, me, "/profile")]),
  "Bağlantılar (Hesap)": (app, me) => site(app, me, "/connections"),
};
const TOOLS: Record<string, Visit> = {
  "get_summary, gün": (app, me) => tool(app, me, "get_summary", {}),
  "get_summary, ay": (app, me) => tool(app, me, "get_summary", { period: "month" }),
  "search_foods": (app, me) => tool(app, me, "search_foods", { query: "yoğurt" }),
  "list_entries": (app, me) => tool(app, me, "list_entries", {}),
  "list_entries, metinle": (app, me) => tool(app, me, "list_entries", { query: "yemek 12" }),
  "log_entries": (app, me) =>
    tool(app, me, "log_entries", {
      client_request_id: randomUUID(),
      entries: [{ eaten_at: today, meal: "lunch", name: "Çorba", nutrients: { energy: 200, protein: 9 }, source: "label", confidence: "high" }],
    }),
};
const CHECKS: Record<string, Visit> = {
  "MCP'nin izin ve rıza sorguları": async ({ db }, { id }) => {
    const passed = await useConnection(db, { userId: id, clientId: CLIENT_ID, issuedAt: Math.floor(Date.now() / 1000) });
    if (!passed || (await consentState({ db, userId: id })) !== "given") throw new Error("İzin ya da rıza yok");
  },
  // Ağ adresi okunamadığı için herkes tek adres sayılır; ayrı adresler girişin dakikalık sınırını aşırmaz.
  "Giriş, parolayla": async (app, me) => {
    const headers = { origin: APP_URL, "content-type": "application/json", "x-real-ip": me.id };
    const { status } = await app.fetch("/api/auth/sign-in/email", { method: "POST", headers, body: JSON.stringify({ email: me.email, password: PASSWORD }) });
    if (status !== 200) throw new Error(`Giriş: ${status}`);
  },
};
/** Kişi başına bir kez yapılabilen işler; en sonda, bu sırayla. */
const LAST: Record<string, Visit> = {
  "Bağlantıyı kesme": (app, me) => site(app, me, `/connections/izin${me.id}`, "DELETE"),
  "Hesabı silme": (app, me) => site(app, me, "/account", "DELETE", { password: PASSWORD }),
};

type Counts = Map<string, { scans: number; rows: number }>;

/** Bağlantı kapanınca sayaçlarını bırakır; hepsi bırakmadan okunan sayı eksik olurdu. */
async function readScans(watch: Client): Promise<Counts> {
  const isOpen = async () => (await watch.query("select 1 from pg_stat_activity where datname = $1 and application_name = 'follow'", [NAME])).rowCount !== 0;
  while (await isOpen()) await new Promise((resolve) => setTimeout(resolve, 20));
  const { rows } = await watch.query("select relname, seq_scan::int, seq_tup_read::int from pg_stat_user_tables where not relname = any($1)", [SHARED]);
  return new Map(rows.map(({ relname, seq_scan, seq_tup_read }) => [relname as string, { scans: seq_scan as number, rows: seq_tup_read as number }]));
}

function describeScans(before: Counts, after: Counts, visits: number): string {
  const found = [...after].flatMap(([table, { scans, rows }]) => {
    const made = scans - (before.get(table)?.scans ?? 0);
    // Boş tabloda dizine bakmak daha uzun sürer; Postgres bilerek taramayı seçer.
    if (made === 0 || rows === (before.get(table)?.rows ?? 0)) return [];
    return `${table} (iş başına ${(made / visits).toFixed(2)}, taramada ${Math.round((rows - (before.get(table)?.rows ?? 0)) / made)} satır)`;
  });
  return found.join(", ") || "yok";
}

const at = (sorted: number[], share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? Number.NaN;
const ms = (value: number) => `${value.toFixed(value < 10 ? 1 : 0)} ms`;

/** İşi kişiler arasında sırayla dolaştırır: art arda gelen iki istek aynı kişinin değildir. */
async function measure(watch: Client, name: string, visit: Visit, people: Person[], { rounds = 1, together = 1 } = {}) {
  const before = await readScans(watch);
  const app = await openApp();
  const queue = Array.from({ length: rounds }, () => people).flat();
  const times: number[] = [];
  // Yeni açılmış sürecin ilk istekleri bağlantı kurar ve anahtarı okur, tabloya girmez.
  const warm = people.length > 20 && rounds > 1 ? 20 : 0;
  for (const person of queue.slice(0, warm)) await visit(app, person);
  const start = performance.now();
  const work = async () => {
    for (let person = queue.shift(); person; person = queue.shift()) {
      const begin = performance.now();
      await visit(app, person);
      times.push(performance.now() - begin);
    }
  };
  await Promise.all(Array.from({ length: together }, work));
  const seconds = (performance.now() - start) / 1000;
  await app.db.$client.end();
  times.sort((a, b) => a - b);
  const scans = describeScans(before, await readScans(watch), times.length + warm);
  const speed = together > 1 ? `, saniyede ${Math.round(times.length / seconds)}` : "";
  print(`| ${name} | ${times.length} | ${ms(at(times, 0.5))} | ${ms(at(times, 0.95))} | ${ms(times.at(-1) ?? Number.NaN)}${speed} | ${scans} |`);
}

const header = (title: string) => print(`\n${title}\n\n| İş | Ölçüm | Ortanca | En yavaş %5 | En uzun | Baştan sona tarama |\n| --- | --- | --- | --- | --- | --- |`);

async function run() {
  await dropDatabase(NAME);
  await createDatabase(NAME);
  await prepareDatabase(URL_OF_DATA);
  await onServer(async (client) => {
    await fillCrowd(client, CROWD);
    await client.query("update account set password = $1", [await hashPassword(PASSWORD)]);
  }, URL_OF_DATA);
  // Bu iki sorgu tabloları baştan sona okur; sayaca karışmasın diye bağlantıları ölçümden önce kapanır.
  const { size, rows } = await onServer(async (client) => {
    const { rows: sizes } = await client.query(`select pg_size_pretty(pg_database_size('${NAME}')) as size, (select count(*) from entries) as entries, (select count(*) from entry_nutrients) as amounts`);
    const people = await client.query<{ id: string; email: string }>(`select id, email from "user" order by id = ${personId("1")} desc, id = ${personId("2")}, id limit 101`);
    const biggest = await client.query<{ id: string; email: string }>(`select id, email from "user" where id = ${personId("2")}`);
    return { size: sizes[0], rows: [...people.rows, ...biggest.rows] };
  }, URL_OF_DATA);
  print(`${CROWD.people} hesap, ${size.entries} kayıt, ${size.amounts} besin değeri, ${size.size}`);
  await onServer(async (watch) => {
    const app = await openApp();
    const people: Person[] = [];
    for (const row of rows) people.push(await meet(app, row));
    await app.db.$client.end();
    const [full, ...others] = people as [Person, ...Person[]];
    const biggest = others.pop()!;

    header(`${others.length} hesap, her birinde ${CROWD.entries} kayıt; istekler tek tek`);
    for (const [name, visit] of Object.entries({ ...PAGES, ...TOOLS, ...CHECKS })) await measure(watch, name, visit, others, { rounds: 3 });
    header(`${CROWD.fullEntries} kayıtlı tek hesap; istekler tek tek`);
    for (const [name, visit] of Object.entries({ ...PAGES, ...TOOLS })) await measure(watch, name, visit, [full], { rounds: 60 });
    header("Aynı anda 20 kişi");
    for (const [name, visit] of Object.entries({ "Bugün": PAGES["Bugün"]!, "get_summary, gün": TOOLS["get_summary, gün"]! }))
      await measure(watch, name, visit, others, { rounds: 5, together: 20 });
    header("Kişi başına bir kez");
    for (const [name, visit] of Object.entries(LAST)) await measure(watch, name, visit, others.slice(0, 50));
    for (const [name, visit] of Object.entries(LAST)) await measure(watch, `${name}, ${CROWD.fullEntries} kayıtlı`, visit, [full]);
    await onServer((client) => fillToCapacity(client, CROWD), URL_OF_DATA);
    await measure(watch, `Hesabı silme, tavanda (${CAPACITY.entries} kayıt, ${CAPACITY.foods} yiyecek)`, LAST["Hesabı silme"]!, [biggest]);
  }, URL_OF_DATA);
  const start = performance.now();
  await prepareDatabase(URL_OF_DATA);
  print(`\nSunucu açılışının veritabanı işi: ${ms(performance.now() - start)}`);
}

try {
  await run();
} finally {
  await dropDatabase(NAME);
}
