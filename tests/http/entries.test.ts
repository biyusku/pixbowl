import { describe, expect, onTestFinished, test, vi } from "vitest";
import { createEntries, deleteEntry, listEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { createFood } from "../../src/server/services/foods.ts";
import { contentsOf } from "../database.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { connect, newId } from "../tools/helpers.ts";
import { startSite } from "./helpers.ts";

const claude = { actor: "claude" } as const;

describe("GET /api/entries", () => {
  test("günün kayıtları servisin yanıtının aynısıdır, sayfa boyu adresten gelir", async () => {
    const { me, call } = await startSite();
    const days = ["2026-12-18", "2026-12-19", "2026-12-19"];
    await createEntries(me, claude, { entries: days.map((eaten_at) => freeEntry({ eaten_at })) });
    const day = { date_from: "2026-12-19", date_to: "2026-12-19" };
    const { status, data } = await call("GET", "/api/entries?date_from=2026-12-19&date_to=2026-12-19&limit=200");
    expect(status).toBe(200);
    expect(data).toEqual(await listEntries(me, { ...day, limit: 200 }));
    expect(data.total).toBe(2);
    expect((await call("GET", "/api/entries?limit=1&offset=1")).data.entries).toHaveLength(1);
  });

  test("sayı olmayan sınır olduğu gibi geri bildirilir; aranan metin günlüğe yazılmaz", async () => {
    const { call } = await startSite();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { status, data } = await call("GET", "/api/entries?limit=-1&offset=çok&query=gizli+kebap");
    const logged = log.mock.calls.flat().join("\n");
    log.mockRestore();
    expect(status).toBe(400);
    expect(data.problems).toMatchObject([
      { field: "limit", received: "-1" },
      { field: "offset", received: "çok" },
    ]);
    expect(logged).toContain('"path":"/api/entries"');
    expect(logged).not.toMatch(/kebap|query/);
  });
});

describe("POST /api/entries", () => {
  test("kayıt yazılır, uyarı ve gün özetiyle döner; geçmişte manual görünür", async () => {
    const { me, call } = await startSite();
    const body = { entries: [freeEntry({ nutrients: { energy: 3200, iron: null } })] };
    const { status, data } = await call("POST", "/api/entries", { body, key: "k1" });
    expect(status).toBe(200);
    expect(data.entries).toEqual((await listEntries(me)).entries);
    expect(data.entries).toMatchObject([{ created_by: "manual", nutrients: { energy: 3200 } }]);
    expect(data.entries[0].nutrients).not.toHaveProperty("iron");
    expect(data.warnings).toMatchObject([{ code: "high_energy" }]);
    expect(data.day_summaries).toEqual([await getSummary(me, { date: "2026-12-19" })]);
    expect((await listChanges(me)).changes).toMatchObject([{ action: "create", actor: "manual" }]);
  });

  test("actor istekten alınmaz", async () => {
    const { me, call } = await startSite();
    const entry = freeEntry();
    for (const body of [{ entries: [entry], actor: "claude" }, { entries: [{ ...entry, created_by: "claude" }] }]) {
      expect((await call("POST", "/api/entries", { body, key: "k1" })).status).toBe(400);
    }
    const headers = { "x-actor": "claude", actor: "claude" };
    const { data } = await call("POST", "/api/entries", { body: { entries: [entry] }, key: "k1", headers });
    expect(data.entries[0].created_by).toBe("manual");
    expect((await listEntries(me)).total).toBe(1);
  });

  test("siteden eklenen kayıt Claude'da, Claude'un eklediği sitede hemen görünür", async () => {
    const site = await startSite();
    const { call: tool } = await connect(site.app);
    await site.call("POST", "/api/entries", { body: { entries: [freeEntry({ name: "Siteden" })] }, key: "k1" });
    const listed = await tool("list_entries", { date_from: "2026-12-19" });
    expect(listed.data.entries).toMatchObject([{ name: "Siteden" }]);
    await tool("log_entries", { ...newId(), entries: [freeEntry({ name: "Claude'dan" })] });
    const { data } = await site.call("GET", "/api/entries");
    expect(data.entries).toMatchObject([
      { name: "Siteden", created_by: "manual" },
      { name: "Claude'dan", created_by: "claude" },
    ]);
  });

  test("aynı kimlikle gelen ikinci istek yeniden yazmaz, farklı içerikse 409 döner", async () => {
    const { me, call } = await startSite();
    const body = { entries: [freeEntry()] };
    const [first, second] = await Promise.all([1, 2].map(() => call("POST", "/api/entries", { body, key: "k1" })));
    expect(second).toMatchObject({ status: 200, data: first?.data });
    const other = await call("POST", "/api/entries", { body: { entries: [freeEntry({ name: "Başka" })] }, key: "k1" });
    expect(other).toMatchObject({ status: 409, data: { code: "conflict", problems: [{ field: "client_request_id" }] } });
    expect((await listEntries(me)).total).toBe(1);
  });

  test("kimliksiz, bozuk ya da geçersiz istek 400 alır ve hiçbir şey yazmaz", async () => {
    const { app, me, cookie, call } = await startSite();
    const body = { entries: [freeEntry(), freeEntry({ grams: -5 })] };
    expect((await call("POST", "/api/entries", { body: { entries: [freeEntry()] } })).data.problems).toMatchObject([
      { field: "client_request_id" },
    ]);
    const { status, data } = await call("POST", "/api/entries", { body, key: "k1" });
    expect(status).toBe(400);
    expect(data).toEqual({
      code: "invalid_input",
      problems: [
        {
          position: 2,
          field: "grams",
          received: -5,
          expected: "pozitif sayı olmalı",
          message: "2. kayıt: grams pozitif sayı olmalı, gelen: -5",
        },
      ],
    });
    const headers = { cookie, origin: app.config.appUrl, "idempotency-key": "k1" };
    const broken = await app.fetch("/api/entries", { method: "POST", headers, body: '{"entries": [gizli' });
    expect(broken.status).toBe(400);
    expect(await broken.json()).toMatchObject({ code: "invalid_input", problems: [{ message: "girdi geçerli JSON olmalı, gelen: yok" }] });
    expect((await listEntries(me)).total).toBe(0);
  });

  test("başka kökenden gelen geçerli istek yazmaz", async () => {
    const { me, call } = await startSite();
    const before = await contentsOf(me.db);
    const headers = { origin: "https://kotu.example" };
    const { status } = await call("POST", "/api/entries", { body: { entries: [freeEntry()] }, key: "k1", headers });
    expect(status).toBe(403);
    expect(await contentsOf(me.db)).toEqual(before);
  });

  test("beklenmeyen istisna 500 döner, ayrıntı ve girdi sızmaz", async () => {
    const { me, call } = await startSite();
    await me.db.$client.query(`alter table entries add constraint "gizli tablo" check (name not like '%kebap%')`);
    onTestFinished(async () => void (await me.db.$client.query('alter table entries drop constraint "gizli tablo"')));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = { entries: [freeEntry({ name: "gizli kebap" })] };
    const { status, data } = await call("POST", "/api/entries", { body, key: "k1" });
    const logged = log.mock.calls.flat().join("\n");
    log.mockRestore();
    expect(status).toBe(500);
    expect(data).toEqual({ code: "internal_error", message: "Sunucuda beklenmeyen bir hata oluştu." });
    expect(logged).toContain('"event":"http_error","method":"POST","path":"/api/entries"');
    expect(logged).not.toMatch(/gizli|insert into/);
    expect((await listEntries(me)).total).toBe(0);
  });
});

describe("PATCH /api/entries/:id", () => {
  test("yalnızca verilen alan değişir; iki günün özeti döner, geçmişte manual görünür", async () => {
    const { me, call } = await startSite();
    await createFood(me, claude, PUMPKIN_SEEDS);
    await createEntries(me, claude, { entries: [libraryEntry()] });
    const { status, data } = await call("PATCH", "/api/entries/1", {
      body: { grams: 40, grams_basis: "with_shell", eaten_at: "2026-12-18" },
      key: "k1",
    });
    expect(status).toBe(200);
    expect(data.entry).toMatchObject({ grams: 40, edible_grams: 28, meal: "snack", day: "2026-12-18", created_by: "claude" });
    expect(data.day_summaries).toEqual([await getSummary(me, { date: "2026-12-18" }), await getSummary(me, { date: "2026-12-19" })]);
    expect((await listChanges(me)).changes[0]).toMatchObject({ action: "update", actor: "manual" });
  });

  test("olmayan kayıt 404, silinmiş kayıt 409, geçersiz alan ya da kimlik 400", async () => {
    const { me, call } = await startSite();
    await createEntries(me, claude, { entries: [freeEntry(), freeEntry()] });
    await deleteEntry(me, claude, { id: 2 });
    const patch = (id: string, body: unknown) => call("PATCH", `/api/entries/${id}`, { body, key: "k1" });
    expect(await patch("99", { meal: "dinner" })).toMatchObject({ status: 404, data: { code: "not_found" } });
    expect(await patch("2", { meal: "dinner" })).toMatchObject({ status: 409, data: { code: "conflict" } });
    expect(await patch("1", { meal: "brunch" })).toMatchObject({ status: 400, data: { problems: [{ field: "meal" }] } });
    expect(await patch("bir", { meal: "dinner" })).toMatchObject({
      status: 400,
      data: { problems: [{ field: "id", received: "bir" }] },
    });
    expect((await patch("1", null)).status).toBe(400);
    expect((await listEntries(me)).entries).toMatchObject([{ id: 1, meal: "lunch" }]);
  });
});

test("silme ve geri getirme: özet iki yönde de güncellenir, yinelenen istek aynı yanıtı alır", async () => {
  const { me, call } = await startSite();
  await createEntries(me, claude, { entries: [freeEntry(), freeEntry()] });
  const energy = (data: any) => data.day_summaries[0].nutrients[0].total;

  const removed = await call("DELETE", "/api/entries/1", { key: "sil" });
  expect(removed).toMatchObject({ status: 200, data: { entry: { id: 1, deleted_at: "2026-12-19T12:00:00.000Z" } } });
  expect(energy(removed.data)).toBe(180);
  expect((await call("DELETE", "/api/entries/1", { key: "sil" })).data).toEqual(removed.data);
  expect(await call("DELETE", "/api/entries/1", { key: "sil-2" })).toMatchObject({
    status: 409,
    data: { problems: [{ message: expect.stringContaining("zaten silinmiş") }] },
  });
  expect((await listEntries(me)).total).toBe(1);

  const restored = await call("POST", "/api/entries/1/restore", { key: "geri" });
  expect(restored).toMatchObject({ status: 200, data: { entry: { id: 1, deleted_at: null } } });
  expect(energy(restored.data)).toBe(360);
  expect((await call("POST", "/api/entries/1/restore", { key: "geri-2" })).status).toBe(409);
  expect((await call("DELETE", "/api/entries/99", { key: "yok" })).status).toBe(404);
  expect((await call("DELETE", "/api/entries/1")).status).toBe(400);
  expect((await listChanges(me)).changes.map(({ action, actor }) => `${actor} ${action}`).slice(0, 2)).toEqual([
    "manual restore",
    "manual delete",
  ]);
});
