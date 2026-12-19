import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { profile } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { getMeta } from "../../src/server/services/meta.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { problemsOf } from "./helpers.ts";

describe("profil", () => {
  test("İstanbul saati ve 04:00 sınırıyla, beden bilgileri boş açılır", () => {
    expect(getProfile(openDatabase(":memory:").db)).toEqual({
      birth_year: null,
      sex: null,
      height_cm: null,
      weight_kg: null,
      activity_level: null,
      goal: null,
      time_zone: "Europe/Istanbul",
      day_start: "04:00",
    });
  });

  test("tohum yeniden çalışınca değişmiş profil ezilmez, ikinci satır açılamaz", () => {
    const { db } = openDatabase(":memory:");
    db.update(profile).set({ day_start: "05:00" }).where(eq(profile.id, 1)).run();
    seedDatabase(db);
    expect(getProfile(db).day_start).toBe("05:00");
    expect(() => db.insert(profile).values({ id: 2, time_zone: "UTC", day_start: "00:00" }).run()).toThrow();
  });

  test("get_meta bugünü profilin saat dilimi ve gün sınırıyla bulur", () => {
    const { db } = openDatabase(":memory:");
    const now = new Date("2026-12-19T01:30:00Z"); // İstanbul'da 04:30
    expect(getMeta(db, now)).toMatchObject({ today: "2026-12-19", day_start: "04:00" });
    db.update(profile).set({ day_start: "05:00" }).where(eq(profile.id, 1)).run();
    expect(getMeta(db, now)).toMatchObject({ today: "2026-12-18", day_start: "05:00" });
  });
});

describe("profil güncelleme", () => {
  test("yalnızca verilen alanlar değişir, null siler", () => {
    const { db } = openDatabase(":memory:");
    updateProfile(db, { actor: "manual" }, { height_cm: 180, weight_kg: 80 });
    const after = updateProfile(db, { actor: "manual" }, { weight_kg: null, goal: "lose" });
    expect(after).toMatchObject({ height_cm: 180, weight_kg: null, goal: "lose", day_start: "04:00" });
    expect(getProfile(db)).toEqual(after);
  });

  test("geçmişe kimin, ne zaman, neyi değiştirdiği yazılır", () => {
    const { db } = openDatabase(":memory:");
    const now = new Date("2026-12-19T10:00:00Z");
    updateProfile(db, { actor: "claude", now }, { day_start: "05:00" });
    expect(listChanges(db).changes).toEqual([
      {
        id: 1,
        at: "2026-12-19T10:00:00.000Z",
        actor: "claude",
        entity: "profile",
        entity_id: "1",
        action: "update",
        before: expect.objectContaining({ day_start: "04:00" }),
        after: expect.objectContaining({ day_start: "05:00" }),
      },
    ]);
  });

  test("değeri değiştirmeyen güncelleme geçmişi şişirmez", () => {
    const { db } = openDatabase(":memory:");
    updateProfile(db, { actor: "claude" }, { day_start: "04:00" });
    expect(listChanges(db).changes).toEqual([]);
  });

  test.each([
    [{ height_cm: 1.8 }, "height_cm 100 ile 250 arasında sayı olmalı, gelen: 1.8"],
    [{ birth_year: 3000 }, "birth_year 1900 ile bu yıl arasında tam sayı olmalı, gelen: 3000"],
    [{ time_zone: "Istanbul" }, 'time_zone IANA saat dilimi olmalı, örnek: Europe/Istanbul, gelen: "Istanbul"'],
    [{ day_start: "4:00" }, 'day_start "SS:DD" biçiminde saat olmalı, örnek: 04:00, gelen: "4:00"'],
    [{}, "girdi en az bir alan içermeli, gelen: {}"],
  ])("geçersiz girdi reddedilir: %j", (input, message) => {
    const { db } = openDatabase(":memory:");
    expect(problemsOf(() => updateProfile(db, { actor: "manual" }, input))[0]?.message).toBe(message);
    expect(listChanges(db).changes).toEqual([]);
  });
});

describe("geçmiş listesi", () => {
  test("en yeniden eskiye sayfalanır ve süzülür", () => {
    const { db } = openDatabase(":memory:");
    for (const weight_kg of [80, 81, 82]) updateProfile(db, { actor: "manual" }, { weight_kg });
    const first = listChanges(db, { limit: 2 });
    expect(first.changes.map((change) => change.after?.weight_kg)).toEqual([82, 81]);
    const second = listChanges(db, { limit: 2, before_id: first.next_before_id ?? undefined });
    expect(second.changes.map((change) => change.after?.weight_kg)).toEqual([80]);
    expect(second.next_before_id).toBeNull();
    expect(listChanges(db, { entity: "profile", entity_id: "1" }).changes).toHaveLength(3);
    expect(listChanges(db, { entity: "entry" }).changes).toEqual([]);
  });
});
