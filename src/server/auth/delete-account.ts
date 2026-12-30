import { eq, sql } from "drizzle-orm";
import { user, verification } from "../db/auth-schema.ts";
import { lockUser, type UserDb, writeAs } from "../db/user.ts";

/**
 * Hesabı ve ona ait her satırı siler; geri dönüşü yoktur. Bütün tablolar kullanıcıya `on delete cascade` ile bağlıdır.
 * Yalnızca `verification` bağlı değildir: asistana verilmiş ama henüz kullanılmamış yetki kodu, kullanıcının kimliğini taşır.
 */
export const deleteAccount = (account: UserDb): Promise<void> =>
  writeAs(account, async (me) => {
    await lockUser(me);
    await me.tx.delete(verification).where(sql`position(${me.userId} in ${verification.value}) > 0`);
    await me.tx.delete(user).where(eq(user.id, me.userId));
  });
