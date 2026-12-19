import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { entries } from "../../src/server/db/nutrition-schema.ts";
import { createEntries, readEntries } from "../../src/server/services/entries.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { errorOf, freeEntry, problemsOf } from "./helpers.ts";

const claude = { actor: "claude" as const };
const countEntries = (db: ReturnType<typeof openDatabase>["db"]) => db.select().from(entries).all().length;

describe("serbest kayıt", () => {
  test("bütün alanlarıyla saklanır; null besin boş kalır, sıfır yazılır", () => {
    const { db } = openDatabase(":memory:");
    const { entries: created } = createEntries(db, claude, {
      entries: [
        freeEntry({
          eaten_at: "2026-12-19T13:30:00+03:00",
          grams: 250,
          quantity_text: "1 kâse",
          note: "ev yapımı",
          nutrients: { energy: 180, vitamin_c: 0, iron: null },
        }),
      ],
    });
    expect(created).toEqual([
      {
        id: 1,
        day: "2026-12-19",
        eaten_at: "2026-12-19T13:30:00+03:00",
        meal: "lunch",
        name: "Mercimek çorbası",
        food_id: null,
        grams: 250,
        grams_basis: "eaten",
        edible_grams: 250,
        edible_ratio: null,
        quantity_text: "1 kâse",
        source: "general_estimate",
        confidence: "medium",
        note: "ev yapımı",
        created_by: "claude",
        deleted_at: null,
        nutrients: { energy: 180, vitamin_c: 0 },
      },
    ]);
    expect(listChanges(db).changes).toMatchObject([
      { entity: "entry", entity_id: "1", action: "create", actor: "claude", before: null, after: created[0] },
    ]);
  });

  test("giren taraf çağırandan gelir, girdiyle değiştirilemez", () => {
    const { db } = openDatabase(":memory:");
    expect(createEntries(db, { actor: "manual" }, { entries: [freeEntry()] }).entries[0]?.created_by).toBe("manual");
    const forged = { entries: [freeEntry({ created_by: "manual" })] };
    expect(problemsOf(() => createEntries(db, claude, forged))[0]?.field).toBe("created_by");
  });
});

describe("kaydın günü", () => {
  const dayOfEntry = (db: ReturnType<typeof openDatabase>["db"], eaten_at: string) =>
    createEntries(db, claude, { entries: [freeEntry({ eaten_at })] }).entries[0]?.day;

  test.each([
    ["03:30 önceki güne", "2026-12-20T03:30:00+03:00", "2026-12-19"],
    ["04:30 o güne", "2026-12-20T04:30:00+03:00", "2026-12-20"],
    ["UTC ile gelen aynı an", "2026-12-20T00:30:00Z", "2026-12-19"],
    ["saniyesiz", "2026-12-20T04:30+03:00", "2026-12-20"],
    ["yalnızca tarih", "2026-12-20", "2026-12-20"],
  ])("%s", (_name, eaten_at, day) => {
    expect(dayOfEntry(openDatabase(":memory:").db, eaten_at)).toBe(day);
  });

  test("gün sınırı ve saat dilimi değişince eski kayıt gün değiştirmez, yenisi yeni ayarı kullanır", () => {
    const { db } = openDatabase(":memory:");
    const eaten_at = "2026-12-20T04:30:00+03:00";
    expect(dayOfEntry(db, eaten_at)).toBe("2026-12-20");
    updateProfile(db, claude, { day_start: "05:00", time_zone: "Europe/London" });
    expect(readEntries(db, [1])[0]?.day).toBe("2026-12-20");
    expect(dayOfEntry(db, eaten_at)).toBe("2026-12-19");
  });

  test.each(["2026-12-20T04:30:00", "20.12.2026", "2026-13-01", "dün"])("belirsiz zaman reddedilir: %s", (eaten_at) => {
    const { db } = openDatabase(":memory:");
    expect(problemsOf(() => dayOfEntry(db, eaten_at))).toMatchObject([
      { position: 1, field: "eaten_at", expected: expect.stringContaining("saat dilimli ISO 8601") },
    ]);
  });
});

describe("toplu yazma", () => {
  test("20 kayıt tek çağrıda yazılır, verilen sırayla döner", () => {
    const { db } = openDatabase(":memory:");
    const list = Array.from({ length: 20 }, (_, index) => freeEntry({ name: `Kayıt ${index + 1}` }));
    const { entries: created } = createEntries(db, claude, { entries: list });
    expect(created.map((entry) => entry.name)).toEqual(list.map((entry) => entry.name));
    expect(countEntries(db)).toBe(20);
  });

  test.each([
    ["negatif gram", { grams: -5 }, "2. kayıt: grams pozitif sayı olmalı, gelen: -5"],
    [
      "negatif besin",
      { nutrients: { energy: 10, sodium: -1 } },
      "2. kayıt: nutrients.sodium sıfır ya da pozitif sayı olmalı (bilinmiyorsa null), gelen: -1",
    ],
    ["metin olarak besin", { nutrients: { energy: "10" } }, /^2\. kayıt: nutrients\.energy sıfır ya da pozitif/],
    ["bilinmeyen besin", { nutrients: { kalori: 10 } }, /^2\. kayıt: nutrients\.kalori bilinmeyen besin; .*energy, protein/],
    ["boş besin listesi", { nutrients: { energy: null } }, /^2\. kayıt: nutrients en az bir besinin/],
    ["Türkçe öğün", { meal: "öğle" }, /^2\. kayıt: meal şunlardan biri olmalı: breakfast, lunch/],
    ["kaynaksız", { source: undefined }, /^2\. kayıt: source şunlardan biri olmalı: .*gelen: yok$/],
  ])("üç kayıttan ikincisi geçersizse hiçbiri yazılmaz: %s", (_name, over, message) => {
    const { db } = openDatabase(":memory:");
    const input = { entries: [freeEntry(), freeEntry(over), freeEntry()] };
    const error = errorOf(() => createEntries(db, claude, input));
    expect(error.code).toBe("invalid_input");
    expect(error.problems.map((item) => item.message)).toEqual([
      typeof message === "string" ? message : expect.stringMatching(message),
    ]);
    expect(countEntries(db)).toBe(0);
    expect(listChanges(db).changes).toEqual([]);
  });

  test("boş liste reddedilir", () => {
    expect(problemsOf(() => createEntries(openDatabase(":memory:").db, claude, { entries: [] }))[0]).toMatchObject({
      position: null,
      field: "entries",
    });
  });

  test("aynı client_request_id ikinci kez kayıt açmaz ve ilk sonucu döndürür", () => {
    const { db } = openDatabase(":memory:");
    const context = { ...claude, client_request_id: "ogle-1" };
    const first = createEntries(db, context, { entries: [freeEntry()] });
    expect(createEntries(db, context, { entries: [freeEntry()] })).toEqual(first);
    expect(countEntries(db)).toBe(1);
    expect(errorOf(() => createEntries(db, context, { entries: [freeEntry({ grams: 5 })] })).code).toBe("conflict");
    expect(countEntries(db)).toBe(1);
  });
});
