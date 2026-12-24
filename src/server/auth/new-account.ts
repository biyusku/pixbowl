import { AsyncLocalStorage } from "node:async_hooks";
import { type Db, type Tx, writeTransaction } from "../db/client.ts";
import { startUser } from "../services/new-user.ts";

/**
 * Better Auth yeni kullanıcıyı ve Google bağını tek işlemde yazar. Profil ile hedefler de o işleme girer: hesap ya bütün
 * satırlarıyla açılır ya hiç açılmaz. Kütüphane kancalarına işlemi vermediği için işlem burada tutulur.
 *
 * `user.create.after` bu işe yaramaz: işlem bittikten sonra çalışır.
 */
export function newAccounts(db: Db) {
  const current = new AsyncLocalStorage<Tx>();
  const transaction = <Result>(run: (tx: Tx) => Promise<Result>) => writeTransaction(db, (tx) => current.run(tx, () => run(tx)));
  return {
    /** Better Auth'a verilen veritabanı: aynı havuz, işlemleri kopan bağlantıya dayanan bizimki. */
    database: Object.create(db, { transaction: { value: transaction } }) as Db,
    /** Kullanıcı satırı yazıldıktan sonra, aynı işlemin içinden çağrılır. */
    async start(userId: string) {
      const tx = current.getStore();
      if (!tx) throw new Error("Hesap bir işlemin içinde açılmalı");
      await startUser(tx, userId);
    },
  };
}
