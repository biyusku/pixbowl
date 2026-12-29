/** Bir kullanıcının belirteciyle hiçbir araç ötekinin verisini göremez ve değiştiremez. Yeni araç, örneği yazılmadan bu dosyadan geçmez. */
import { expect, test } from "vitest";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { ME } from "../database.ts";
import { startApp } from "../helpers.ts";
import { addNeighbor, expectNoTrace, expectOwned, NEIGHBOR_DRINKS, NEIGHBOR_ENTRIES, NEIGHBOR_FOODS, OWNED, queriesDuring, rowsOf, sharedKey } from "../neighbor.ts";
import { freeEntry } from "../services/helpers.ts";
import { EXAMPLES, WRITE_TOOLS } from "./examples.ts";
import { connect } from "./helpers.ts";

/** Belirteç gerçek OAuth akışından alınır. */
async function start({ neighbor: withNeighbor }: { neighbor: boolean }) {
  const app = await startApp();
  const neighbor = withNeighbor ? await addNeighbor(app.db) : undefined;
  const { client, call } = await connect(app, { userId: ME });
  let writes = 0;
  const request = (name: string, args: object) =>
    call(name, WRITE_TOOLS.includes(name) ? { client_request_id: sharedKey(writes++), ...args } : args);
  return { app, client, request, me: { db: app.db, userId: ME }, neighbor: neighbor! };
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
  expect(expectOwned(queries, ME)).toEqual(new Set(OWNED));
});

test("komşunun numarası, hiç olmayan numarayla birebir aynı yanıtı alır ve hiçbir şey yazılmaz", async () => {
  const { request, me, neighbor } = await start({ neighbor: true });
  const MISSING = 987654;
  const before = [await rowsOf(me), await rowsOf(neighbor)];
  /** Örnekteki numaranın (listeyse ilkinin) yerine başka bir numara. */
  const replaceId = (args: object, key: string, id: number) =>
    JSON.parse(JSON.stringify(args, (name, value: unknown) => (name !== key ? value : Array.isArray(value) ? [id, ...value.slice(1)] : id))) as object;
  const tried = new Set<string>();
  for (const [name, args] of EXAMPLES) {
    for (const key of ["id", "food_id", "from_entries", "remove"]) {
      if (!JSON.stringify(args).includes(`"${key}":`)) continue;
      tried.add(`${name} ${key}`);
      const theirs = key === "remove" ? NEIGHBOR_DRINKS : (name === "upsert_foods" && key === "id") || key === "food_id" ? NEIGHBOR_FOODS : NEIGHBOR_ENTRIES;
      for (const id of theirs) {
        const seen = await request(name, replaceId(args, key, id));
        const unknown = await request(name, replaceId(args, key, MISSING));
        expect(seen.isError, name).toBe(true);
        expect(seen, name).toEqual(JSON.parse(JSON.stringify(unknown).replaceAll(String(MISSING), String(id))));
      }
    }
  }
  expect(tried).toEqual(new Set(["upsert_foods id", "upsert_foods from_entries", "log_entries food_id", "update_entries id", "delete_entry id", "restore_entry id", "log_water remove"]));
  expect([await rowsOf(me), await rowsOf(neighbor)]).toEqual(before);
});

test("listede komşunun tek kaydı varsa kullanıcının kendi kayıtları da düzeltilmez; yanıt hiç olmayan numaranınkiyle aynıdır", async () => {
  const { request, me, neighbor } = await start({ neighbor: true });
  await createEntries(me, { actor: "manual" }, { entries: [freeEntry(), freeEntry()] });
  const mine = (await listEntries(me)).entries.map(({ id }) => id);
  const before = [await rowsOf(me), await rowsOf(neighbor)];
  const attempt = (id: number) => request("update_entries", { entries: [mine[0]!, id, mine[1]!].map((each) => ({ id: each, note: "olmamalı" })) });
  for (const id of NEIGHBOR_ENTRIES) {
    const seen = await attempt(id);
    expect(seen.isError).toBe(true);
    expect(seen).toEqual(JSON.parse(JSON.stringify(await attempt(987654)).replaceAll("987654", String(id))));
    expectNoTrace(seen, "update_entries");
  }
  expect([await rowsOf(me), await rowsOf(neighbor)]).toEqual(before);
});
