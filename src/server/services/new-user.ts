import type { Tx } from "../db/client.ts";
import { profile, targets } from "../db/nutrition-schema.ts";
import { SEED_NUTRIENTS } from "../db/seed.ts";

/** Başlangıç hedefleri geçmişe girilen kayıtlarda da geçerli olsun diye eski bir tarihle başlar. */
export const SEED_TARGET_DATE = "2000-01-01";

/**
 * Yeni kullanıcının profil satırını ve hazır hedeflerini yazar. Hesabı açan işlemin içinden çağrılır, o yüzden havuz değil
 * süren işlem ister: profilsiz bir kullanıcı ne okuyabilir ne yazabilir, yarım kalan hesap açma da hiç iz bırakmaz.
 */
export async function startUser(tx: Tx, userId: string): Promise<void> {
  await tx.insert(profile).values({ user_id: userId, time_zone: "Europe/Istanbul", day_start: "04:00" });
  await tx.insert(targets).values(
    SEED_NUTRIENTS.flatMap(({ key, target }) =>
      target ? [{ user_id: userId, nutrient_key: key, valid_from: SEED_TARGET_DATE, ...target }] : [],
    ),
  );
}
