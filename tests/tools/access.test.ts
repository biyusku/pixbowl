/** Bütün araçların ortak güvenceleri: kapsam, tekrar güvenliği ve geçmişte kimin yazdığı. */
import pg from "pg";
import { expect, test, vi } from "vitest";
import { entries, water } from "../../src/server/db/nutrition-schema.ts";
import { SCOPE_TEXTS } from "../../src/server/scopes.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { contentsOf } from "../database.ts";
import { callTool, CHATGPT_CLIENT, CLAUDE_CLIENT } from "../helpers.ts";
import { EXAMPLES, READ_TOOLS, WRITE_TOOLS } from "./examples.ts";
import { connect, newId, startTools } from "./helpers.ts";

const WRITES = EXAMPLES.filter(([name]) => WRITE_TOOLS.includes(name));
const READS = EXAMPLES.filter(([name]) => READ_TOOLS.includes(name));

test("yalnızca okuma kapsamıyla hiçbir yazma aracı çalışmaz ve hiçbir şey yazılmaz, okuma araçları çalışır", async () => {
  const { app, call } = await startTools();
  for (const [name, args] of WRITES.slice(0, 2)) await call(name, { ...newId(), ...args });
  const reader = await connect(app, { scope: "nutrition:read" });
  const before = await contentsOf(app.db);
  expect(new Set(WRITES.map(([name]) => name))).toEqual(new Set(WRITE_TOOLS));
  for (const [name, args] of WRITES) {
    await expect(reader.call(name, { ...newId(), ...args }), name).rejects.toThrow(/insufficient|scope|403|forbidden/i);
  }
  expect(await contentsOf(app.db)).toEqual(before);
  for (const [name, args] of READS) expect((await reader.call(name, args)).isError, name).toBe(false);
});

test("belirteçsiz çağrı her araçta 401 alır", async () => {
  const { app } = await startTools();
  for (const name of [...READ_TOOLS, ...WRITE_TOOLS]) expect((await callTool(app, undefined, name)).status, name).toBe(401);
});

// İstemci kendini öteki asistanın adıyla tanıtır: yazan, belirtecin istemcisinden çıkar.
test.each([
  ["claude", CLAUDE_CLIENT, "ChatGPT"],
  ["chatgpt", CHATGPT_CLIENT, "Claude"],
] as const)("araçların her yazması geçmişte ve kayıtta %s olarak görünür", async (key, client, name) => {
  const { me, call } = await startTools(undefined, { client, name });
  for (const [name, args] of WRITES) {
    expect((await call(name, { ...newId(), ...args })).isError, name).toBe(false);
  }
  const { changes } = await listChanges(me);
  expect(new Set(changes.map(({ actor }) => actor))).toEqual(new Set([key]));
  for (const table of [entries, water]) {
    expect(new Set((await me.db.select({ by: table.created_by }).from(table)).map(({ by }) => by))).toEqual(new Set([key]));
  }
  expect(new Set(changes.map(({ entity, action }) => `${entity} ${action}`))).toEqual(
    new Set([
      "food create",
      "food update",
      "food delete",
      "entry create",
      "entry update",
      "entry delete",
      "entry restore",
      "water create",
      "water delete",
      "target create",
      "profile update",
    ]),
  );
});

test("client_request_id her yazma aracında zorunludur; yinelenen çağrı yazmaz ve aynı yanıtı döner", async () => {
  const { app, call } = await startTools();
  for (const [name, args] of WRITES) {
    const before = await contentsOf(app.db);
    const missing = await call(name, args);
    expect(missing, name).toMatchObject({ isError: true, data: { problems: [{ field: "client_request_id" }] } });
    expect(await contentsOf(app.db), name).toEqual(before);

    const request = { ...newId(), ...args };
    const first = await call(name, request);
    const after = await contentsOf(app.db);
    expect(after, name).not.toEqual(before);
    expect(await call(name, request), name).toEqual(first);
    expect(await contentsOf(app.db), name).toEqual(after);
  }
});

/** İzin ekranının saydığı veri türleri ve tuttukları tablolar. */
const DATA = {
  "Günlüğünü": ["entries", "entry_nutrients", "foods", "food_nutrients", "water"],
  hedeflerini: ["targets"],
  "beden bilgilerini": ["profile"],
};
/** Kişinin verisi olmayanlar: ortak besin listesi, rıza denetimi, bağlantının kendisi, tekrar güvenliği ve yazmanın geçmişe düşen izi. */
const OTHER = ["nutrients", "consents", "connections", "client_requests", "audit_log", /^oauth_/, "jwks"];

test("hiçbir araç, izin ekranının saymadığı bir veriye dokunmaz", async () => {
  expect(SCOPE_TEXTS["nutrition:read"]).toBe(`${Object.keys(DATA).join(", ").replace(/, (?!.*, )/, " ve ")} okuma`);
  const { app, call } = await startTools();
  const tables = (await app.db.$client.query<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public'")).rows.map(({ name }) => name);
  const queries = vi.spyOn(pg.Client.prototype, "query");
  for (const [name, args] of EXAMPLES) {
    queries.mockClear();
    expect((await call(name, WRITE_TOOLS.includes(name) ? { ...newId(), ...args } : args)).isError, name).toBe(false);
    const texts = queries.mock.calls.map(([query]) => (typeof query === "string" ? query : ((query as { text?: string }).text ?? ""))).join("\n");
    const touched = tables.filter((table) => texts.includes(`"${table}"`));
    // Boş çıkarsa casus sorguları görmüyordur.
    expect(touched, name).toContain("oauth_consent");
    const allowed = [...Object.values(DATA).flat(), ...OTHER];
    expect(touched.filter((table) => !allowed.some((one) => (typeof one === "string" ? one === table : one.test(table)))), name).toEqual([]);
  }
  queries.mockRestore();
});
