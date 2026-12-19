import { isDeepStrictEqual } from "node:util";
import type { Db, Reader } from "../db/client.ts";
import { type ACTORS, auditLog } from "../db/nutrition-schema.ts";

export type Actor = (typeof ACTORS)[number];

export type WriteContext = {
  /** İşlemi kimin yaptığı. Girdiden değil, çağıran katmandan gelir. */
  actor: Actor;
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

/**
 * Yazan her servis fonksiyonu buradan geçer: hepsi tek işlemde olur, hata çıkarsa hiçbiri yazılmaz.
 */
export function write<Result>(db: Db, context: WriteContext, run: (write: Write) => Result): Result {
  const { actor, now = new Date() } = context;
  return db.transaction(
    (tx) =>
      run({
        tx,
        now,
        actor,
        record: (change) => {
          if (isDeepStrictEqual(change.before, change.after)) return;
          tx.insert(auditLog)
            .values({ ...change, at: now.toISOString(), actor })
            .run();
        },
      }),
    // Yazma kilidi baştan alınır; okuduktan sonra yazmaya geçerken "database is locked" hatası çıkmaz.
    { behavior: "immediate" },
  );
}
