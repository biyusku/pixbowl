/** Bütün araçların ortak güvenceleri: kapsam, tekrar güvenliği ve geçmişte kimin yazdığı. */
import { expect, test } from "vitest";
import { listChanges } from "../../src/server/services/history.ts";
import { callTool, type TestApp } from "../helpers.ts";
import { EXAMPLES, READ_TOOLS, WRITE_TOOLS } from "./examples.ts";
import { connect, newId, startTools } from "./helpers.ts";

const TABLES = [
  "foods",
  "food_nutrients",
  "entries",
  "entry_nutrients",
  "targets",
  "profile",
  "audit_log",
  "client_requests",
];
/** Beslenme tablolarının bütün içeriği. */
const contents = ({ sqlite }: TestApp) =>
  Object.fromEntries(TABLES.map((table) => [table, sqlite.prepare(`select * from ${table}`).all()]));

const WRITES = EXAMPLES.filter(([name]) => WRITE_TOOLS.includes(name));
const READS = EXAMPLES.filter(([name]) => READ_TOOLS.includes(name));

test("yalnızca okuma kapsamıyla hiçbir yazma aracı çalışmaz ve hiçbir şey yazılmaz, okuma araçları çalışır", async () => {
  const { app, call } = await startTools();
  for (const [name, args] of WRITES.slice(0, 2)) await call(name, { ...newId(), ...args });
  const reader = await connect(app, "nutrition:read");
  const before = contents(app);
  expect(new Set(WRITES.map(([name]) => name))).toEqual(new Set(WRITE_TOOLS));
  for (const [name, args] of WRITES) {
    await expect(reader.call(name, { ...newId(), ...args }), name).rejects.toThrow(/insufficient|scope|403|forbidden/i);
  }
  expect(contents(app)).toEqual(before);
  for (const [name, args] of READS) expect((await reader.call(name, args)).isError, name).toBe(false);
});

test("belirteçsiz çağrı her araçta 401 alır", async () => {
  const { app } = await startTools();
  for (const name of [...READ_TOOLS, ...WRITE_TOOLS]) expect((await callTool(app, undefined, name)).status, name).toBe(401);
});

test("araçların her yazması geçmişte claude olarak görünür", async () => {
  const { db, call } = await startTools();
  for (const [name, args] of WRITES) {
    expect((await call(name, { ...newId(), ...args })).isError, name).toBe(false);
  }
  const { changes } = await listChanges(db);
  expect(new Set(changes.map(({ actor }) => actor))).toEqual(new Set(["claude"]));
  expect(new Set(changes.map(({ entity, action }) => `${entity} ${action}`))).toEqual(
    new Set([
      "food create",
      "food update",
      "entry create",
      "entry update",
      "entry delete",
      "entry restore",
      "target create",
      "profile update",
    ]),
  );
});

test("client_request_id her yazma aracında zorunludur; yinelenen çağrı yazmaz ve aynı yanıtı döner", async () => {
  const { app, call } = await startTools();
  for (const [name, args] of WRITES) {
    const before = contents(app);
    const missing = await call(name, args);
    expect(missing, name).toMatchObject({ isError: true, data: { problems: [{ field: "client_request_id" }] } });
    expect(contents(app), name).toEqual(before);

    const request = { ...newId(), ...args };
    const first = await call(name, request);
    const after = contents(app);
    expect(after, name).not.toEqual(before);
    expect(await call(name, request), name).toEqual(first);
    expect(contents(app), name).toEqual(after);
  }
});
