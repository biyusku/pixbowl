/**
 * Kişisel tablolara giden her sorgu bu dosyadan geçer. Servisler veritabanını tek başına almaz, sahibiyle birlikte alır:
 * kullanıcısı söylenmemiş çağrı derlenmez.
 */
import { and, eq, getTableColumns, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { type Db, readTransaction, type Tx, writeTransaction } from "./client.ts";
import { profile } from "./nutrition-schema.ts";

/** Bir kullanıcının verisi, işlem dışında: uçlar ve araçlar servislere bunu verir. */
export type UserDb = { readonly db: Db; readonly userId: string };
/** Aynısı, süren bir işlemin içinde. İçinde `db` yoktur, yanlışlıkla başka bağlantıya sorgu gidemez. */
export type UserTx = { readonly tx: Tx; readonly userId: string };
export type UserData = UserDb | UserTx;

/** Kişisel tablonun yalnızca bu kullanıcıya ait satırları, varsa öteki koşullarla birlikte. */
export const mine = (table: { user_id: PgColumn }, { userId }: UserData, ...conditions: (SQL | undefined)[]) =>
  and(eq(table.user_id, userId), ...conditions);

/** Tablonun sahibi dışındaki sütunları. Okunan satır yanıta ve geçmişe girer, kullanıcı kimliği oralara yazılmaz. */
export function withoutOwner<Table extends PgTable & { user_id: PgColumn }>(table: Table): Omit<Table["_"]["columns"], "user_id"> {
  const { user_id: _owner, ...columns } = getTableColumns(table);
  return columns as never;
}

/**
 * Birkaç sorguyla kurulan yanıtı tek bir anın verisiyle okur: araya giren yazma ya bütün sorgularda görünür ya hiçbirinde,
 * yani toplam ile kayıtlar birbirini tutar. Süren bir işlemin içinden çağrılınca o işlemde okur.
 */
export async function read<Result>(user: UserData, run: (user: UserTx) => Promise<Result>): Promise<Result> {
  if ("tx" in user) return run(user);
  return readTransaction(user.db, (tx) => run({ tx, userId: user.userId }));
}

export const writeAs = <Result>({ db, userId }: UserDb, run: (user: UserTx) => Promise<Result>): Promise<Result> =>
  writeTransaction(db, (tx) => run({ tx, userId }));

/**
 * Kullanıcının yazmalarını sıraya koyar; işlemin ilk sorgusudur. Başka sırayla kilitleyen işlemler birbirini beklerdi.
 *
 * @returns Kullanıcının profili var mı; hesap az önce silinmiş olabilir.
 */
export const lockUser = async (user: UserTx): Promise<boolean> =>
  (await user.tx.select({ user_id: profile.user_id }).from(profile).where(mine(profile, user)).for("update")).length > 0;
