import { lt } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { session } from "./auth-schema.ts";
import { clientRequests } from "./nutrition-schema.ts";

const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Tekrar güvenliği kopan bağlantı içindir, dakikalar sürer; otuz günden eski istek kaydı işe yaramaz. Ayrı zamanlayıcı yoktur:
 * her yazma kendi sahibinin eskilerini, her açılış artık yazmayanlarınkini siler.
 */
export const isOldRequest = (now: Date) => lt(clientRequests.created_at, new Date(now.getTime() - KEPT_MS).toISOString());

export async function deleteOldRequests(db: NodePgDatabase): Promise<void> {
  await db.delete(clientRequests).where(isOldRequest(new Date()));
}

/**
 * Oturum satırı ağ adresi ve tarayıcı adı taşır; süresi dolunca tutulmasının nedeni kalmaz. Kütüphane süresi dolanı yalnızca
 * o çerezle yeniden gelinirse siler. Burada her açılış ve herhangi birinin her girişi, herkesin süresi dolmuşlarını siler.
 */
export async function deleteExpiredSessions(db: NodePgDatabase): Promise<void> {
  await db.delete(session).where(lt(session.expiresAt, new Date()));
}
