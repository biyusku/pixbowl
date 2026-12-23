import { expect, test, vi } from "vitest";
import { createEntries } from "../../src/server/services/entries.ts";
import { getHistory } from "../../src/server/services/history.ts";
import { freeEntry } from "../services/helpers.ts";
import { connect, newId } from "../tools/helpers.ts";
import { startSite } from "./helpers.ts";

test("Claude'un ve sitenin değişiklikleri servisin yanıtının aynısıyla gelir; sayfa sayfa okunur", async () => {
  const { me, call } = await startSite();
  await createEntries(me, { actor: "claude" }, { entries: [freeEntry(), freeEntry({ name: "Ayran" })] });
  await call("DELETE", "/api/entries/2", { key: "sil-1" });

  const { status, data, headers } = await call("GET", "/api/changes?limit=2");
  expect([status, headers.get("cache-control")]).toEqual([200, "no-store"]);
  expect(data).toEqual(await getHistory(me, { limit: 2 }));
  expect(data.changes.map(({ actor, action, subject }: any) => [actor, action, subject.name])).toEqual([
    ["manual", "delete", "Ayran"],
    ["claude", "create", "Ayran"],
  ]);
  const older = await call("GET", `/api/changes?limit=2&before_id=${data.next_before_id}`);
  expect(older.data.changes.map(({ id }: any) => id)).toEqual([1]);
  expect(older.data.next_before_id).toBeNull();
});

test.each(["limit=0", "limit=201", "limit=abc", "before_id=dün", "before_id=1&before_id=2", "entity=entry"])(
  "bozuk sorgu 400 alır: %s",
  async (query) => {
    const { call } = await startSite();
    const { status, data } = await call("GET", `/api/changes?${query}`);
    expect([status, data.code]).toEqual([400, "invalid_input"]);
    expect(data.problems[0].field).toBe(query.split("=")[0]);
  },
);

test("geçmişin içeriği sunucu günlüğüne düşmez", async () => {
  const { me, call } = await startSite();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await createEntries(me, { actor: "claude" }, { entries: [freeEntry({ name: "Gizli çorba", note: "gizli not" })] });
  expect(JSON.stringify((await call("GET", "/api/changes")).data)).toContain("gizli not");
  await call("GET", "/api/changes?limit=gizli-soru");
  const lines = [...log.mock.calls, ...error.mock.calls].flat().join("\n");
  expect(lines).toContain("/api/changes");
  expect(lines.toLocaleLowerCase("tr")).not.toContain("gizli");
});

test("kabul testi: sitede silinen kayıt özetten düşer, Claude restore_entry ile geri getirir, ikisi de geçmiştedir", async () => {
  const { app, call } = await startSite();
  const { call: tool } = await connect(app);
  const energy = async () => (await call("GET", "/api/summary?date=2026-12-19")).data.nutrients[0].total;
  await tool("log_entries", { ...newId(), entries: [freeEntry()] });
  expect(await energy()).toBe(180);
  await call("DELETE", "/api/entries/1", { key: "sil-1" });
  expect(await energy()).toBeNull();
  expect((await tool("restore_entry", { ...newId(), id: 1 })).isError).toBe(false);
  expect(await energy()).toBe(180);
  const { data } = await call("GET", "/api/changes");
  expect(data.changes.map(({ actor, action }: any) => `${actor} ${action}`)).toEqual(["claude restore", "manual delete", "claude create"]);
});
