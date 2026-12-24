import type { Tx } from "../db/client.ts";
import { profile } from "../db/nutrition-schema.ts";

/**
 * Yeni kullanıcının profil satırını yazar; hedefleri yoktur, kişi ilk açılışta kendisi koyar. Hesabı açan işlemin içinden
 * çağrılır, o yüzden havuz değil süren işlem ister: profilsiz bir kullanıcı ne okuyabilir ne yazabilir, yarım kalan hesap
 * açma da hiç iz bırakmaz.
 */
export async function startUser(tx: Tx, userId: string): Promise<void> {
  await tx.insert(profile).values({ user_id: userId, time_zone: "Europe/Istanbul", day_start: "04:00", first_run_step: "targets" });
}
