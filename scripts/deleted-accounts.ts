/**
 * Yedekten geri yüklenen veritabanı, o andan sonra silinmiş hesapları da geri getirir. Bu komut onları bulur ve istenirse
 * yeniden siler (README, "Yedek ve geri yükleme"). Eski veritabanından yalnızca okur.
 *
 * Adresler parola taşır: komut satırına değil ortam değişkenlerine yazılır. Çıktıda yalnızca hesap numaraları ve sayılar
 * vardır; veritabanının hata iletisi adres ya da satır içerebildiği için yazılmaz, yalnızca kodu yazılır.
 */
import { parseArgs } from "node:util";
import { asc, inArray, lte } from "drizzle-orm";
import { deleteAccount } from "../src/server/auth/delete-account.ts";
import { user } from "../src/server/db/auth-schema.ts";
import { type Db, openPool } from "../src/server/db/client.ts";

const USAGE = `Kullanımı: ESKI_DATABASE_URL ve YENI_DATABASE_URL ortam değişkenleriyle
  pnpm silinenler --an 2026-12-24T10:00:00Z            silinmiş hesapları listeler
  pnpm silinenler --an 2026-12-24T10:00:00Z --sil 3    listelenen 3 hesabı yeni veritabanından siler
--an: yedeğin geri yüklendiği an, saat dilimiyle.`;

/** Kişinin kendi hatası: iletisi olduğu gibi yazılır. */
class Refused extends Error {}

function readInput() {
  let values: { an?: string; sil?: string };
  try {
    ({ values } = parseArgs({ options: { an: { type: "string" }, sil: { type: "string" } } }));
  } catch {
    throw new Refused(USAGE);
  }
  const { ESKI_DATABASE_URL: old, YENI_DATABASE_URL: restored } = process.env;
  const at = /T.*(Z|[+-]\d\d:\d\d)$/.test(values.an ?? "") ? new Date(values.an!) : undefined;
  if (!old || !restored || !at || Number.isNaN(at.getTime()) || (values.sil !== undefined && !/^\d+$/.test(values.sil))) throw new Refused(USAGE);
  return { old, restored, at, expected: values.sil === undefined ? undefined : Number(values.sil) };
}

/**
 * Yeni veritabanında olup eskisinde olmayan hesaplar. `at`'ten sonra açılmış olanlar sayılmaz: site yeni veritabanına
 * çevrildikten sonra gelen kişi de eskisinde yoktur, ama hesabını silmiş değildir.
 */
async function findDeleted(old: Db, restored: Db, at: Date): Promise<string[]> {
  const before = await restored.select({ id: user.id }).from(user).where(lte(user.createdAt, at)).orderBy(asc(user.id));
  const ids = before.map(({ id }) => id);
  const living = new Set((await old.select({ id: user.id }).from(user).where(inArray(user.id, ids))).map(({ id }) => id));
  // Eskisi boşsa ya da başka bir veritabanıysa herkes "silinmiş" görünürdü.
  if (ids.length > 0 && living.size === 0) throw new Refused("Eski veritabanında bu hesapların hiçbiri yok. Adresleri denetle; bir şey silinmedi.");
  return ids.filter((id) => !living.has(id));
}

async function run() {
  const { old: oldUrl, restored: restoredUrl, at, expected } = readInput();
  const [old, restored] = [openPool(oldUrl, { max: 1 }), openPool(restoredUrl, { max: 1 })];
  try {
    const deleted = await findDeleted(old, restored, at);
    console.log(`Geri yüklenen andan sonra silinmiş hesap: ${deleted.length}`);
    for (const id of deleted) console.log(id);
    if (expected === undefined) return;
    if (expected !== deleted.length) throw new Refused(`--sil ${expected} listelenen sayıyı tutmuyor; bir şey silinmedi.`);
    for (const userId of deleted) await deleteAccount({ db: restored, userId });
    console.log(`Yeni veritabanından silinen hesap: ${deleted.length}`);
  } finally {
    await Promise.all([old.$client.end(), restored.$client.end()]);
  }
}

try {
  await run();
} catch (error) {
  const { code, cause } = error as { code?: unknown; cause?: { code?: unknown } };
  console.error(error instanceof Refused ? error.message : `Tamamlanamadı; veritabanı hatası: ${String(cause?.code ?? code ?? "bilinmiyor")}`);
  process.exitCode = 1;
}
