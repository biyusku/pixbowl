/** Bir kullanıcının belirteciyle hiçbir araç ötekinin verisini göremez ve değiştiremez. Yeni araç, örneği yazılmadan bu dosyadan geçmez. */
import { expect, test } from "vitest";
import { OWNER_ID } from "../../src/server/auth/auth.ts";
import { startApp } from "../helpers.ts";
import { addNeighbor, expectNoTrace, expectOwned, NEIGHBOR_ENTRIES, NEIGHBOR_FOODS, queriesDuring, rowsOf, sharedKey } from "../neighbor.ts";
import { EXAMPLES, WRITE_TOOLS } from "./examples.ts";
import { connect } from "./helpers.ts";

/** Belirteç gerçek OAuth akışından alınır. */
async function start({ neighbor: withNeighbor }: { neighbor: boolean }) {
  const app = await startApp();
  const neighbor = withNeighbor ? await addNeighbor(app.db) : undefined;
  const { client, call } = await connect(app, { userId: OWNER_ID });
  let writes = 0;
  const request = (name: string, args: object) =>
    call(name, WRITE_TOOLS.includes(name) ? { client_request_id: sharedKey(writes++), ...args } : args);
  return { app, client, request, me: { db: app.db, userId: OWNER_ID }, neighbor: neighbor! };
}

test("her aracın ayrım denemesi var", async () => {
  const { client } = await start({ neighbor: false });
  const { tools } = await client.listTools();
  expect(new Set(EXAMPLES.map(([name]) => name))).toEqual(new Set(tools.map(({ name }) => name)));
  for (const tool of tools) expect(JSON.stringify(tool), tool.name).not.toMatch(/user_?id/i);
});

test("hiçbir aracın yanıtı komşunun verisiyle değişmez, komşunun hiçbir satırı değişmez", async () => {
  const alone = await start({ neighbor: false });
  const expected = [];
  for (const [name, args] of EXAMPLES) expected.push(await alone.request(name, args));

  const { request, neighbor } = await start({ neighbor: true });
  const before = await rowsOf(neighbor);
  for (const [index, [name, args]] of EXAMPLES.entries()) {
    const result = await request(name, args);
    expect(result.isError, name).toBe(false);
    expect(result, name).toEqual(expected[index]);
    expectNoTrace(result, name);
  }
  expect(await rowsOf(neighbor)).toEqual(before);
});

test("kişisel tabloya giden her sorgu belirtecin sahibini söyler", async () => {
  const { request } = await start({ neighbor: true });
  const queries = await queriesDuring(async () => {
    for (const [name, args] of EXAMPLES) await request(name, args);
  });
  expect(expectOwned(queries, OWNER_ID)).toEqual(new Set(["profile", "targets", "foods", "entries", "audit_log", "client_requests"]));
});

test("komşunun numarası, hiç olmayan numarayla birebir aynı yanıtı alır ve hiçbir şey yazılmaz", async () => {
  const { request, me, neighbor } = await start({ neighbor: true });
  const MISSING = 987654;
  const before = [await rowsOf(me), await rowsOf(neighbor)];
  /** Örnekteki numaranın yerine başka bir numara. */
  const replaceId = (args: object, key: string, id: number) =>
    JSON.parse(JSON.stringify(args, (name, value: unknown) => (name === key ? id : value))) as object;
  const tried = new Set<string>();
  for (const [name, args] of EXAMPLES) {
    for (const key of ["id", "food_id"]) {
      if (!JSON.stringify(args).includes(`"${key}":`)) continue;
      tried.add(`${name} ${key}`);
      for (const id of name === "upsert_food" || key === "food_id" ? NEIGHBOR_FOODS : NEIGHBOR_ENTRIES) {
        const seen = await request(name, replaceId(args, key, id));
        const unknown = await request(name, replaceId(args, key, MISSING));
        expect(seen.isError, name).toBe(true);
        expect(seen, name).toEqual(JSON.parse(JSON.stringify(unknown).replaceAll(String(MISSING), String(id))));
      }
    }
  }
  expect(tried).toEqual(new Set(["upsert_food id", "log_entries food_id", "update_entry id", "delete_entry id", "restore_entry id"]));
  expect([await rowsOf(me), await rowsOf(neighbor)]).toEqual(before);
});
