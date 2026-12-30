import { and, asc, eq, lt, notExists, sql } from "drizzle-orm";
import { oauthAccessToken, oauthClient, oauthConsent, oauthRefreshToken, verification } from "../db/auth-schema.ts";
import { connectionName } from "../assistants.ts";
import type { Db } from "../db/client.ts";
import { connections } from "../db/nutrition-schema.ts";
import { lockUser, mine, read, type UserData, type UserDb, writeAs } from "../db/user.ts";
import { clockTime, dayOf } from "../services/day.ts";
import { notFound } from "../services/errors.ts";
import { getProfile } from "../services/profile.ts";

/*
 * Asistanın bağlantısı, kişinin o istemciye verdiği izindir (`oauth_consent` satırı). Erişim belirteci imzalıdır ve
 * veritabanında yoktur: iznin silinmesi onu kendiliğinden geçersiz kılmaz. O yüzden her MCP isteği izne bakar.
 */

/** Son kullanım bu kadar eskimeden yeniden yazılmaz: her istekte yazmak, okuyan aracı da yazan yapardı. */
const WRITE_EVERY_MS = 5 * 60 * 1000;

type Use = { userId: string; clientId: string; /** Belirtecin kesildiği an, saniye. */ issuedAt: number };

/**
 * Belirtecin izni duruyor mu; duruyorsa son kullanımı yazar. İzin silinip yeniden verildiyse önceki izinle kesilmiş
 * belirteç yine geçmez. Hesap silinince izin de silindiği için sahibi kalmamış belirteç de buradan döner.
 */
export async function useConnection(db: Db, { userId, clientId, issuedAt }: Use, now = new Date()): Promise<boolean> {
  const [consent] = await db
    .select({ id: oauthConsent.id, since: oauthConsent.createdAt, granted: oauthConsent.updatedAt })
    .from(oauthConsent)
    .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
    .orderBy(asc(oauthConsent.createdAt))
    .limit(1);
  // Belirtecin zamanı saniyeye yuvarlıdır.
  if (!consent || !(issuedAt >= Math.floor(consent.since.getTime() / 1000))) return false;

  const user = { db, userId };
  const [used] = await db.select({ at: connections.last_used_at }).from(connections).where(mine(connections, user, eq(connections.consent_id, consent.id)));
  // Yeniden izin verildikten sonraki ilk kullanım beklemeden yazılır: açık duran bağlama sayfası onu bekler.
  const stale = new Date(Math.max(now.getTime() - WRITE_EVERY_MS, consent.granted.getTime())).toISOString();
  if (used && used.at >= stale) return true;
  const last_used_at = now.toISOString();
  await db
    .insert(connections)
    .values({ consent_id: consent.id, user_id: userId, last_used_at })
    .onConflictDoUpdate({ target: connections.consent_id, set: { last_used_at }, setWhere: lt(connections.last_used_at, stale) });
  return true;
}

export type Connection = {
  id: string;
  /** Claude, Claude Code ya da ChatGPT; listede olmayan istemcinin adresi. */
  name: string;
  /** null: izin verilmiş ama uygulama daha hiç bağlanmamış. */
  last_used_at: string | null;
  /** Uygulama son izinden sonra bağlandıysa o iznin anı. Yeniden bağlanan kişide eski kullanım "bağlandı" sayılmasın. */
  connected_since: string | null;
};

export async function readConnections(user: UserData): Promise<Connection[]> {
  return read(user, async (me) => {
    const consents = await me.tx
      .select({ id: oauthConsent.id, clientId: oauthConsent.clientId, declared: oauthClient.name, granted: oauthConsent.updatedAt })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(oauthConsent.userId, me.userId))
      .orderBy(asc(oauthConsent.createdAt), asc(oauthConsent.id));
    const uses = await me.tx.select({ id: connections.consent_id, at: connections.last_used_at }).from(connections).where(mine(connections, me));
    return consents.map(({ id, clientId, declared, granted }) => {
      const last_used_at = uses.find((use) => use.id === id)?.at ?? null;
      const since = granted.toISOString();
      return { id, name: connectionName(clientId, declared), last_used_at, connected_since: last_used_at !== null && last_used_at >= since ? since : null };
    });
  });
}

export type ConnectionList = {
  today: string;
  /** Son kullanımın günü ve yerel saati, geçmiştekiyle aynı gün sınırıyla. */
  connections: (Omit<Connection, "last_used_at"> & { last_used: { day: string; time: string } | null })[];
};

export const listConnections = (user: UserData, now = new Date()): Promise<ConnectionList> =>
  read(user, async (me) => {
    const profile = await getProfile(me);
    const local = (at: Date) => ({ day: dayOf(at, profile), time: clockTime(at, profile.time_zone) });
    const rows = await readConnections(me);
    return {
      today: dayOf(now, profile),
      connections: rows.map(({ last_used_at, ...row }) => ({ ...row, last_used: last_used_at === null ? null : local(new Date(last_used_at)) })),
    };
  });

/**
 * Bağlantıyı keser: izni, yenileme belirteçlerini ve henüz kullanılmamış yetki kodlarını siler. Eldeki erişim belirtecini
 * bir sonraki isteğinde `useConnection` geri çevirir. Kayıtlara dokunmaz.
 */
export const disconnect = (user: UserDb, id: string): Promise<{ disconnected: true }> =>
  writeAs(user, async (me) => {
    await lockUser(me);
    const [consent] = await me.tx
      .select({ clientId: oauthConsent.clientId })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.id, id), eq(oauthConsent.userId, me.userId)));
    if (!consent) throw notFound("bağlantı", "id", id);
    const { clientId } = consent;
    await me.tx.delete(oauthConsent).where(and(eq(oauthConsent.userId, me.userId), eq(oauthConsent.clientId, clientId)));
    await me.tx.delete(oauthAccessToken).where(and(eq(oauthAccessToken.userId, me.userId), eq(oauthAccessToken.clientId, clientId)));
    await me.tx.delete(oauthRefreshToken).where(and(eq(oauthRefreshToken.userId, me.userId), eq(oauthRefreshToken.clientId, clientId)));
    // Yetki kodunun kimin olduğu ayrı bir sütunda değil, saklanan metnin içindedir.
    await me.tx
      .delete(verification)
      .where(and(sql`position(${me.userId} in ${verification.value}) > 0`, sql`position(${clientId} in ${verification.value}) > 0`));
    return { disconnected: true };
  });

/**
 * Yeni izin yazılmadan önce çağrılır: izni olmayan istemcinin yenileme belirteci kalmışsa siler. Bağlantı kesilirken
 * süren bir yenileme, silmeden sonra yeni bir belirteç yazabilir; o belirteç yeni iznin altında dirilmesin.
 */
export async function forgetLeftovers({ db, userId }: UserDb): Promise<void> {
  for (const table of [oauthRefreshToken, oauthAccessToken]) {
    const consent = db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, table.clientId)));
    await db.delete(table).where(and(eq(table.userId, userId), notExists(consent)));
  }
}
