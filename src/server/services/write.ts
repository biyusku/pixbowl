import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { eq } from "drizzle-orm";
import * as z from "zod";
import { type ACTORS, auditLog, clientRequests, profile } from "../db/nutrition-schema.ts";
import { isOldRequest } from "../db/old-requests.ts";
import { mine, type UserDb, type UserTx, writeAs } from "../db/user.ts";
import { problem, ServiceError } from "./errors.ts";
import { parseInput, requiredText } from "./input.ts";

export type Actor = (typeof ACTORS)[number];

export type WriteContext = {
  /** İşlemi kimin yaptığı. Girdiden değil, çağıran katmandan gelir. */
  actor: Actor;
  /** İsteğin istemcide üretilen kimliği. Aynı kimlik ve içerikle gelen ikinci istek yeniden yazmaz. */
  client_request_id?: string;
  /** Yalnızca testler verir. */
  now?: Date;
};

type Change = Omit<typeof auditLog.$inferInsert, "id" | "user_id" | "at" | "actor">;

export type Write = {
  user: UserTx;
  now: Date;
  actor: Actor;
  /** Değişiklikleri geçmişe yazar. Önceki ve sonraki değer aynıysa yazılacak bir şey yoktur. */
  record: (...changes: Change[]) => Promise<void>;
};

export const clientRequestId = requiredText(200);

/** Alan sırası ve `undefined` fark yaratmasın diye anahtarlar sıralanarak özetlenir. */
function hashInput(input: unknown): string {
  const canonical = JSON.stringify(input, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Yazan her servis fonksiyonu buradan geçer: hepsi tek işlemde olur, hata çıkarsa hiçbiri yazılmaz
 * ve istek kimliği de harcanmaz (düzeltilmiş istek aynı kimlikle gelebilir).
 *
 * Kullanıcının yazmaları profil satırının kilidiyle sıraya girer: aynı anda gelen iki eş isteğin ikincisi birincinin
 * yanıtını bulur, okuyup hesaplayan iki düzeltme de birbirini ezmez. Başka kullanıcının yazması beklenmez.
 *
 * @param operation Fonksiyonun adı; aynı kimlik başka bir işlem için kullanılamaz.
 * @param input Fonksiyona gelen ham girdi.
 */
export async function write<Result>(
  user: UserDb,
  context: WriteContext,
  operation: string,
  input: unknown,
  run: (write: Write) => Promise<Result>,
): Promise<Result> {
  const { actor, now = new Date() } = context;
  const id =
    context.client_request_id === undefined
      ? undefined
      : parseInput(z.object({ client_request_id: clientRequestId }), context).client_request_id;

  return writeAs(user, async (user) => {
    // İlk sorgu bu olmalı: sonrakiler, sırada beklerken tamamlanmış yazmaları görür.
    const ownProfile = user.tx.select({ user_id: profile.user_id }).from(profile).where(mine(profile, user));
    const locked = await ownProfile.for("update");
    if (locked.length === 0) throw new Error("Kullanıcının profil satırı yok");

    const input_hash = hashInput(input);
    const sameId = id ? mine(clientRequests, user, eq(clientRequests.client_request_id, id)) : undefined;
    const [previous] = sameId ? await user.tx.select().from(clientRequests).where(sameId) : [];
    if (previous) {
      if (previous.operation === operation && previous.input_hash === input_hash) return previous.response as Result;
      const expected = "daha önce başka bir içerikle kullanıldı; yeni istek için yeni bir kimlik olmalı";
      throw new ServiceError("conflict", [problem({ field: "client_request_id", received: id, expected })]);
    }

    const at = now.toISOString();
    const response = await run({
      user,
      now,
      actor,
      record: async (...changes) => {
        const rows = changes
          .filter(({ before, after }) => !isDeepStrictEqual(before, after))
          .map((change) => ({ ...change, user_id: user.userId, at, actor }));
        if (rows.length > 0) await user.tx.insert(auditLog).values(rows);
      },
    });
    if (id) {
      const row = { user_id: user.userId, client_request_id: id, operation, input_hash, response, created_at: at };
      await user.tx.insert(clientRequests).values(row);
      await user.tx.delete(clientRequests).where(mine(clientRequests, user, isOldRequest(now)));
    }
    return response;
  });
}
