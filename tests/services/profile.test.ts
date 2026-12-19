import { eq } from "drizzle-orm";
import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { profile } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { getMeta } from "../../src/server/services/meta.ts";
import { getProfile } from "../../src/server/services/profile.ts";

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
