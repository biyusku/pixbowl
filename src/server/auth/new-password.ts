import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq, gt, like, sql } from "drizzle-orm";
import { account, oauthAccessToken, oauthConsent, oauthRefreshToken, session, user, verification } from "../db/auth-schema.ts";
import type { Db } from "../db/client.ts";
import { lockUser, type UserTx, writeAs } from "../db/user.ts";
import { CREDENTIAL } from "./own-password.ts";
import { cleanEmail } from "./password.ts";

/*
 * Parolasını unutan kişinin bağlantısı. E-posta servisi yoktur: bağlantıyı siteyi işleten, sunucunun içindeki komutla
 * (new-password-link.ts) alır ve kişinin kayıtlı adresine yollar. Bağlantının kodu bir kez ve 24 saat geçer; veritabanında
 * kendisi değil özeti durur.
 */

const VALID_MS = 24 * 60 * 60 * 1000;
const KIND = "new-password:";
/** Kod 256 bit rastgeledir, denenerek bulunamaz: yavaş özet ve deneme sınırı gerekmez. */
const identifierOf = (code: string) => KIND + createHash("sha256").update(code).digest("base64url");

/** Kişinin kullanılmamış kodları. */
const codesOf = ({ userId }: { userId: string }) => and(eq(verification.value, userId), like(verification.identifier, `${KIND}%`));

/** Yeni kod; öncekiler geçersiz olur. Bu e-postayla hesap yoksa null. */
export async function createPasswordCode(db: Db, email: string, now = new Date()): Promise<string | null> {
  const [found] = await db.select({ id: user.id }).from(user).where(eq(user.email, cleanEmail(email)));
  if (!found) return null;
  return writeAs({ db, userId: found.id }, async (me) => {
    // Aynı anda iki kod istenirse biri ötekini bekler; hesap o arada silinmiş olabilir.
    if (!(await lockUser(me))) return null;
    await me.tx.delete(verification).where(codesOf(me));
    const code = randomBytes(32).toString("base64url");
    await me.tx.insert(verification).values({ id: randomUUID(), identifier: identifierOf(code), value: me.userId, expiresAt: new Date(now.getTime() + VALID_MS) });
    return code;
  });
}

/** Kodun geçerli olduğu hesap; kod kullanılmış, eskimiş ya da uydurmaysa undefined. */
export async function readPasswordCode(db: Db, code: string, now = new Date()): Promise<{ userId: string; email: string } | undefined> {
  const [found] = await db
    .select({ userId: user.id, email: user.email })
    .from(verification)
    .innerJoin(user, eq(user.id, verification.value))
    .where(and(eq(verification.identifier, identifierOf(code)), gt(verification.expiresAt, now)));
  return found;
}

/** Oturumlar, asistana verilmiş izinler, belirteçleri ve henüz kullanılmamış yetki kodları. */
async function closeEverything({ tx, userId }: UserTx): Promise<void> {
  for (const table of [oauthConsent, oauthAccessToken, oauthRefreshToken, session]) await tx.delete(table).where(eq(table.userId, userId));
  await tx.delete(verification).where(sql`position(${userId} in ${verification.value}) > 0`);
}

/**
 * Kodu kullanır, yeni parolayı yazar ve hesabı bütün cihazlarda ve asistanlarda kapatır; hepsi ya da hiçbiri. Aynı anda gelen
 * iki istekten yalnızca biri kodu kullanabilir.
 *
 * @param hash Yeni parolanın özeti.
 * @returns Kod hâlâ geçerli miydi.
 */
export const setNewPassword = (db: Db, { userId, code, hash }: { userId: string; code: string; hash: string }, now = new Date()): Promise<boolean> =>
  writeAs({ db, userId }, async (me) => {
    await lockUser(me);
    const used = await me.tx
      .delete(verification)
      .where(and(eq(verification.identifier, identifierOf(code)), eq(verification.value, userId), gt(verification.expiresAt, now)))
      .returning({ id: verification.id });
    if (used.length === 0) return false;
    const changed = await me.tx
      .update(account)
      .set({ password: hash })
      .where(and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)))
      .returning({ id: account.id });
    // Parolalı girişten önce açılmış hesabın parola satırı yoktur.
    if (changed.length === 0) {
      await me.tx.insert(account).values({ id: randomUUID(), accountId: userId, providerId: CREDENTIAL, userId, password: hash, updatedAt: now });
    }
    await closeEverything(me);
    return true;
  });
