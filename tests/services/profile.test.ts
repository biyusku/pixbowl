import { describe, expect, test } from "vitest";
import { openTestUser } from "../database.ts";
import { profile } from "../../src/server/db/nutrition-schema.ts";
import { seedDatabase } from "../../src/server/db/seed.ts";
import { getMeta } from "../../src/server/services/meta.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { problemsOf } from "./helpers.ts";

describe("profil", () => {
  test("İstanbul saati ve 04:00 sınırıyla, beden bilgileri boş açılır", async () => {
    expect(await getProfile(await openTestUser())).toEqual({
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

  test("tohum yeniden çalışınca değişmiş profil ezilmez, kullanıcıya ikinci satır açılamaz", async () => {
    const me = await openTestUser();
    await me.db.update(profile).set({ day_start: "05:00" });
    await seedDatabase(me.db);
    expect((await getProfile(me)).day_start).toBe("05:00");
    await expect(async () => await me.db.insert(profile).values({ user_id: me.userId, time_zone: "UTC", day_start: "00:00" })).rejects.toThrow();
  });

  test("get_meta bugünü profilin saat dilimi ve gün sınırıyla bulur", async () => {
    const me = await openTestUser();
    const now = new Date("2026-12-19T01:30:00Z"); // İstanbul'da 04:30
    expect(await getMeta(me, now)).toMatchObject({ today: "2026-12-19", day_start: "04:00" });
    await me.db.update(profile).set({ day_start: "05:00" });
    expect(await getMeta(me, now)).toMatchObject({ today: "2026-12-18", day_start: "05:00" });
  });
});

describe("profil güncelleme", () => {
  test("yalnızca verilen alanlar değişir, null siler", async () => {
    const me = await openTestUser();
    await updateProfile(me, { actor: "manual" }, { height_cm: 180, weight_kg: 80 });
    const after = await updateProfile(me, { actor: "manual" }, { weight_kg: null, goal: "lose" });
    expect(after).toMatchObject({ height_cm: 180, weight_kg: null, goal: "lose", day_start: "04:00" });
    expect(await getProfile(me)).toEqual(after);
  });

  test("geçmişe kimin, ne zaman, neyi değiştirdiği yazılır", async () => {
    const me = await openTestUser();
    const now = new Date("2026-12-19T10:00:00Z");
    await updateProfile(me, { actor: "claude", now }, { day_start: "05:00" });
    expect((await listChanges(me)).changes).toEqual([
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

  test("değeri değiştirmeyen güncelleme geçmişi şişirmez", async () => {
    const me = await openTestUser();
    await updateProfile(me, { actor: "claude" }, { day_start: "04:00" });
    expect((await listChanges(me)).changes).toEqual([]);
  });

  test.each([
    [{ height_cm: 1.8 }, "height_cm 100 ile 250 arasında sayı olmalı, gelen: 1.8"],
    [{ birth_year: 3000 }, "birth_year 1900 ile 2008 arasında tam sayı olmalı (yalnızca 18 yaşından büyükler içindir), gelen: 3000"],
    [{ time_zone: "Istanbul" }, 'time_zone IANA saat dilimi olmalı, örnek: Europe/Istanbul, gelen: "Istanbul"'],
    [{ day_start: "4:00" }, 'day_start "SS:DD" biçiminde saat olmalı, örnek: 04:00, gelen: "4:00"'],
    [{}, "girdi en az bir alan içermeli, gelen: {}"],
  ])("geçersiz girdi reddedilir: %j", async (input, message) => {
    const me = await openTestUser();
    expect((await problemsOf(() => updateProfile(me, { actor: "manual" }, input)))[0]?.message).toBe(message);
    expect((await listChanges(me)).changes).toEqual([]);
  });
});

describe("geçmiş listesi", () => {
  test("en yeniden eskiye sayfalanır ve süzülür", async () => {
    const me = await openTestUser();
    for (const weight_kg of [80, 81, 82]) await updateProfile(me, { actor: "manual" }, { weight_kg });
    const first = await listChanges(me, { limit: 2 });
    expect(first.changes.map((change) => change.after?.weight_kg)).toEqual([82, 81]);
    const second = await listChanges(me, { limit: 2, before_id: first.next_before_id ?? undefined });
    expect(second.changes.map((change) => change.after?.weight_kg)).toEqual([80]);
    expect(second.next_before_id).toBeNull();
    expect((await listChanges(me, { entity: "profile", entity_id: "1" })).changes).toHaveLength(3);
    expect((await listChanges(me, { entity: "entry" })).changes).toEqual([]);
  });
});
