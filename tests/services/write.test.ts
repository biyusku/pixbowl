import { describe, expect, test } from "vitest";
import { openDatabase } from "../../src/server/db/client.ts";
import { clientRequests } from "../../src/server/db/nutrition-schema.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { getProfile, updateProfile } from "../../src/server/services/profile.ts";
import { write } from "../../src/server/services/write.ts";
import { errorOf } from "./helpers.ts";

const claude = (client_request_id?: string) => ({ actor: "claude" as const, client_request_id });

describe("tekrar güvenliği", () => {
  test("aynı kimlik ve içerik yeniden yazmaz, aradaki değişikliğe rağmen ilk sonucu döndürür", () => {
    const { db } = openDatabase(":memory:");
    const first = updateProfile(db, claude("istek-1"), { weight_kg: 80, height_cm: 180 });
    updateProfile(db, claude(), { weight_kg: 82 });
    // Alanların sırası içeriği değiştirmez.
    const second = updateProfile(db, claude("istek-1"), { height_cm: 180, weight_kg: 80 });
    expect(second).toEqual(first);
    expect(getProfile(db).weight_kg).toBe(82);
    expect(listChanges(db).changes).toHaveLength(2);
  });

  test("aynı kimlik farklı içerikle hata verir ve bir şey yazmaz", () => {
    const { db } = openDatabase(":memory:");
    updateProfile(db, claude("istek-1"), { weight_kg: 80 });
    const error = errorOf(() => updateProfile(db, claude("istek-1"), { weight_kg: 81 }));
    expect(error.code).toBe("conflict");
    expect(error.problems[0]).toMatchObject({ field: "client_request_id", received: "istek-1" });
    expect(getProfile(db).weight_kg).toBe(80);
  });

  test("aynı kimlik başka bir işlem için kullanılamaz", () => {
    const { db } = openDatabase(":memory:");
    const input = { weight_kg: 80 };
    updateProfile(db, claude("istek-1"), input);
    expect(errorOf(() => write(db, claude("istek-1"), "baska_islem", input, () => null)).code).toBe("conflict");
  });

  test("başarısız istek kimliği harcamaz ve yarım iş bırakmaz", () => {
    const { db } = openDatabase(":memory:");
    expect(() =>
      write(db, claude("istek-1"), "update_profile", { weight_kg: 80 }, ({ tx, record }) => {
        tx.insert(clientRequests)
          .values({ client_request_id: "x", operation: "x", input_hash: "x", response: 1, created_at: "x" })
          .run();
        record({ entity: "profile", entity_id: "1", action: "update", before: { a: 1 }, after: { a: 2 } });
        throw new Error("yarıda kaldı");
      }),
    ).toThrow("yarıda kaldı");
    expect(listChanges(db).changes).toEqual([]);
    expect(db.select().from(clientRequests).all()).toEqual([]);
    expect(updateProfile(db, claude("istek-1"), { weight_kg: 80 }).weight_kg).toBe(80);
  });

  test("kimliksiz istekler birbirini engellemez, boş kimlik reddedilir", () => {
    const { db } = openDatabase(":memory:");
    updateProfile(db, claude(), { weight_kg: 80 });
    updateProfile(db, claude(), { weight_kg: 81 });
    expect(db.select().from(clientRequests).all()).toEqual([]);
    expect(errorOf(() => updateProfile(db, claude(" "), { weight_kg: 82 })).problems[0]?.field).toBe("client_request_id");
  });
});
