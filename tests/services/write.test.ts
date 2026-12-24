import { describe, expect, test } from "vitest";
import { addUser, openTestUser } from "../database.ts";
import { clientRequests } from "../../src/server/db/nutrition-schema.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { write } from "../../src/server/services/write.ts";
import { errorOf } from "./helpers.ts";

const claude = (client_request_id?: string) => ({ actor: "claude" as const, client_request_id });

describe("tekrar güvenliği", () => {
  test("aynı kimlik ve içerik yeniden yazmaz, aradaki değişikliğe rağmen ilk sonucu döndürür", async () => {
    const me = await openTestUser();
    const first = await updateProfile(me, claude("istek-1"), { weight_kg: 80, height_cm: 180 });
    await updateProfile(me, claude(), { weight_kg: 82 });
    // Alanların sırası içeriği değiştirmez.
    const second = await updateProfile(me, claude("istek-1"), { height_cm: 180, weight_kg: 80 });
    expect(second).toEqual(first);
    expect((await getProfile(me)).weight_kg).toBe(82);
    expect((await listChanges(me)).changes).toHaveLength(2);
  });

  test("aynı kimlik farklı içerikle hata verir ve bir şey yazmaz", async () => {
    const me = await openTestUser();
    await updateProfile(me, claude("istek-1"), { weight_kg: 80 });
    const error = await errorOf(() => updateProfile(me, claude("istek-1"), { weight_kg: 81 }));
    expect(error.code).toBe("conflict");
    expect(error.problems[0]).toMatchObject({ field: "client_request_id", received: "istek-1" });
    expect((await getProfile(me)).weight_kg).toBe(80);
  });

  test("aynı kimlik başka bir işlem için kullanılamaz", async () => {
    const me = await openTestUser();
    const input = { weight_kg: 80 };
    await updateProfile(me, claude("istek-1"), input);
    expect((await errorOf(() => write(me, claude("istek-1"), "baska_islem", input, async () => null))).code).toBe("conflict");
  });

  test("başarısız istek kimliği harcamaz ve yarım iş bırakmaz", async () => {
    const me = await openTestUser();
    await expect(() =>
      write(me, claude("istek-1"), "update_profile", { weight_kg: 80 }, async ({ user: { tx, userId }, record }) => {
        await tx.insert(clientRequests)
          .values({ user_id: userId, client_request_id: "x", operation: "x", input_hash: "x", response: 1, created_at: "2026-12-19T12:00:00.000Z" });
        await record({ entity: "profile", entity_id: "1", action: "update", before: { a: 1 }, after: { a: 2 } });
        throw new Error("yarıda kaldı");
      }),
    ).rejects.toThrow("yarıda kaldı");
    expect((await listChanges(me)).changes).toEqual([]);
    expect(await me.db.select().from(clientRequests)).toEqual([]);
    expect((await updateProfile(me, claude("istek-1"), { weight_kg: 80 })).weight_kg).toBe(80);
  });

  test("kimliksiz istekler birbirini engellemez, boş kimlik reddedilir", async () => {
    const me = await openTestUser();
    await updateProfile(me, claude(), { weight_kg: 80 });
    await updateProfile(me, claude(), { weight_kg: 81 });
    expect(await me.db.select().from(clientRequests)).toEqual([]);
    expect((await errorOf(() => updateProfile(me, claude(" "), { weight_kg: 82 }))).problems[0]?.field).toBe("client_request_id");
  });
});

test("yazma, sahibinin 30 günden eski istek kayıtlarını siler; yenisine ve başkasınınkine dokunmaz", async () => {
  const me = await openTestUser();
  const other = await addUser(me.db, "oteki");
  const at = (days: number, hours = 0) => new Date(Date.parse("2026-12-19T12:00:00Z") - (days * 24 + hours) * 3_600_000);
  const save = (person: UserDb, id: string, now: Date) => updateProfile(person, { actor: "claude", client_request_id: id, now }, { weight_kg: 80 });
  await save(other, "ötekinin eskisi", at(90));
  await save(me, "çok eski", at(60));
  await save(me, "sınırın dışında", at(30, 1));
  await save(me, "sınırın içinde", at(30, -1));
  await save(me, "şimdi", at(0));
  const { rows } = await me.db.$client.query("select client_request_id as id from client_requests order by created_at");
  expect(rows.map(({ id }) => id)).toEqual(["ötekinin eskisi", "sınırın içinde", "şimdi"]);
  // Kayıtlar ve geçmiş durur; silinen yalnızca yinelemeyi tanıyan satırdır.
  expect((await listChanges(me)).changes).toHaveLength(1);
});
