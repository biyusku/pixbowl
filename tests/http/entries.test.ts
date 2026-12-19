import { describe, expect, test, vi } from "vitest";
import { createEntries, listEntries } from "../../src/server/services/entries.ts";
import { freeEntry } from "../services/helpers.ts";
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
