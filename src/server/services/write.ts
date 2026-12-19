import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { eq } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { type ACTORS, auditLog, clientRequests } from "../db/nutrition-schema.ts";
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

type Change = Omit<typeof auditLog.$inferInsert, "id" | "at" | "actor">;

export type Write = {
  tx: Reader;
  now: Date;
  actor: Actor;
  /** Değişikliği geçmişe yazar. Önceki ve sonraki değer aynıysa yazılacak bir şey yoktur. */
  record: (change: Change) => void;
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
 * @param operation Fonksiyonun adı; aynı kimlik başka bir işlem için kullanılamaz.
 * @param input Fonksiyona gelen ham girdi.
 */
export function write<Result>(
  db: Db,
  context: WriteContext,
  operation: string,
  input: unknown,
  run: (write: Write) => Result,
): Result {
  const { actor, now = new Date() } = context;
  const id =
    context.client_request_id === undefined
      ? undefined
      : parseInput(z.object({ client_request_id: clientRequestId }), context).client_request_id;

  return db.transaction(
    (tx) => {
      const input_hash = hashInput(input);
      const previous = id && tx.select().from(clientRequests).where(eq(clientRequests.client_request_id, id)).get();
      if (previous) {
        if (previous.operation === operation && previous.input_hash === input_hash) return previous.response as Result;
        throw new ServiceError("conflict", [
          problem({
            field: "client_request_id",
            received: id,
            expected: "daha önce başka bir içerikle kullanıldı; yeni istek için yeni bir kimlik olmalı",
          }),
        ]);
      }

      const response = run({
        tx,
        now,
        actor,
        record: (change) => {
          if (isDeepStrictEqual(change.before, change.after)) return;
          tx.insert(auditLog)
            .values({ ...change, at: now.toISOString(), actor })
            .run();
        },
      });
      if (id) {
        tx.insert(clientRequests)
          .values({ client_request_id: id, operation, input_hash, response, created_at: now.toISOString() })
          .run();
      }
      return response;
    },
    // Yazma kilidi baştan alınır; okuduktan sonra yazmaya geçerken "database is locked" hatası çıkmaz.
    { behavior: "immediate" },
  );
}
