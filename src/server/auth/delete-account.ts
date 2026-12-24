import { eq, sql } from "drizzle-orm";
import { user, verification } from "../db/auth-schema.ts";
import { profile } from "../db/nutrition-schema.ts";
import { mine, type UserDb, writeAs } from "../db/user.ts";

/** Bundan eski oturumla hesap silinmez: açık unutulmuş bir telefonu eline alan geri alınamayacak bir iş yapamasın. */
const RECENT_MS = 24 * 60 * 60 * 1000;
export const isRecent = ({ createdAt }: { createdAt: Date }) => Date.now() - createdAt.getTime() < RECENT_MS;

/**
 * Hesabı ve ona ait her satırı siler; geri dönüşü yoktur. Bütün tablolar kullanıcıya `on delete cascade` ile bağlıdır.
 * Yalnızca `verification` bağlı değildir: Claude'a verilmiş ama henüz kullanılmamış yetki kodu, kullanıcının kimliğini taşır.
 */
export const deleteAccount = (account: UserDb): Promise<void> =>
  writeAs(account, async (me) => {
    // Yazan istekler de önce bu satırı kilitler. Tersi sırayla kilitlenirse silme ile süren bir yazma birbirini bekler.
    await me.tx.select({ user_id: profile.user_id }).from(profile).where(mine(profile, me)).for("update");
    await me.tx.delete(verification).where(sql`position(${me.userId} in ${verification.value}) > 0`);
    await me.tx.delete(user).where(eq(user.id, me.userId));
  });
