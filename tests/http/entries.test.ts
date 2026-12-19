import { describe, expect, test, vi } from "vitest";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { freeEntry } from "../services/helpers.ts";
import { connect, newId } from "../tools/helpers.ts";
import { startSite } from "./helpers.ts";

const claude = { actor: "claude" } as const;

describe("GET /api/entries", () => {
  test("günün kayıtları servisin yanıtının aynısıdır, sayfa boyu adresten gelir", async () => {
    const { db, call } = await startSite();
    const days = ["2026-12-18", "2026-12-19", "2026-12-19"];
    createEntries(db, claude, { entries: days.map((eaten_at) => freeEntry({ eaten_at })) });
    const day = { date_from: "2026-12-19", date_to: "2026-12-19" };
    const { status, data } = await call("GET", "/api/entries?date_from=2026-12-19&date_to=2026-12-19&limit=200");
    expect(status).toBe(200);
    expect(data).toEqual(listEntries(db, { ...day, limit: 200 }));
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
    const { db, call } = await startSite();
    const body = { entries: [freeEntry({ nutrients: { energy: 3200, iron: null } })] };
    const { status, data } = await call("POST", "/api/entries", { body, key: "k1" });
    expect(status).toBe(200);
    expect(data.entries).toEqual(listEntries(db).entries);
    expect(data.entries).toMatchObject([{ created_by: "manual", nutrients: { energy: 3200 } }]);
    expect(data.entries[0].nutrients).not.toHaveProperty("iron");
    expect(data.warnings).toMatchObject([{ code: "high_energy" }]);
    expect(data.day_summaries).toEqual([getSummary(db, { date: "2026-12-19" })]);
    expect(listChanges(db).changes).toMatchObject([{ action: "create", actor: "manual" }]);
  });

  test("actor istekten alınmaz", async () => {
    const { db, call } = await startSite();
    const entry = freeEntry();
    for (const body of [{ entries: [entry], actor: "claude" }, { entries: [{ ...entry, created_by: "claude" }] }]) {
      expect((await call("POST", "/api/entries", { body, key: "k1" })).status).toBe(400);
    }
    const headers = { "x-actor": "claude", actor: "claude" };
    const { data } = await call("POST", "/api/entries", { body: { entries: [entry] }, key: "k1", headers });
    expect(data.entries[0].created_by).toBe("manual");
    expect(listEntries(db).total).toBe(1);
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
    const { db, call } = await startSite();
    const body = { entries: [freeEntry()] };
    const [first, second] = await Promise.all([1, 2].map(() => call("POST", "/api/entries", { body, key: "k1" })));
    expect(second).toMatchObject({ status: 200, data: first?.data });
    const other = await call("POST", "/api/entries", { body: { entries: [freeEntry({ name: "Başka" })] }, key: "k1" });
    expect(other).toMatchObject({ status: 409, data: { code: "conflict", problems: [{ field: "client_request_id" }] } });
    expect(listEntries(db).total).toBe(1);
  });

  test("kimliksiz, bozuk ya da geçersiz istek 400 alır ve hiçbir şey yazmaz", async () => {
    const { app, db, cookie, call } = await startSite();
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
    expect(listEntries(db).total).toBe(0);
  });

  test("başka kökenden gelen geçerli istek yazmaz", async () => {
    const { sqlite, call } = await startSite();
    const before = sqlite.serialize();
    const headers = { origin: "https://kotu.example" };
    const { status } = await call("POST", "/api/entries", { body: { entries: [freeEntry()] }, key: "k1", headers });
    expect(status).toBe(403);
    expect(sqlite.serialize().equals(before)).toBe(true);
  });

  test("beklenmeyen istisna 500 döner, ayrıntı ve girdi sızmaz", async () => {
    const { db, sqlite, call } = await startSite();
    sqlite.exec("create trigger dur before insert on entries begin select raise(abort, 'gizli tablo'); end");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = { entries: [freeEntry({ name: "gizli kebap" })] };
    const { status, data } = await call("POST", "/api/entries", { body, key: "k1" });
    const logged = log.mock.calls.flat().join("\n");
    log.mockRestore();
    expect(status).toBe(500);
    expect(data).toEqual({ code: "internal_error", message: "Sunucuda beklenmeyen bir hata oluştu." });
    expect(logged).toContain('"event":"http_error","method":"POST","path":"/api/entries"');
    expect(logged).not.toMatch(/gizli|insert into/);
    expect(listEntries(db).total).toBe(0);
  });
});
