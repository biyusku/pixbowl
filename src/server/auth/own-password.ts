import { and, eq } from "drizzle-orm";
import { account } from "../db/auth-schema.ts";
import type { UserDb } from "../db/user.ts";
import type { Auth } from "./auth.ts";

/** Parolanın özetini taşıyan hesap satırının sağlayıcısı; adını kütüphane koyar. */
export const CREDENTIAL = "credential";

/** Parola bu kişinin mi? Oturumu açık kişiye, geri alınamayacak bir işten önce sorulur. */
export async function isOwnPassword(auth: Auth, { db, userId }: UserDb, password: string): Promise<boolean> {
  const [own] = await db.select({ hash: account.password }).from(account).where(and(eq(account.userId, userId), eq(account.providerId, CREDENTIAL)));
  if (!own?.hash) return false;
  return (await auth.$context).password.verify({ hash: own.hash, password });
}
