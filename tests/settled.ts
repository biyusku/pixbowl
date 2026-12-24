import { CONSENT_VERSION } from "../src/server/legal/consent.ts";
import { NOTICE_VERSION } from "../src/server/legal/notice.ts";
import { profile, targets } from "../src/server/db/nutrition-schema.ts";
import { mine, type UserDb } from "../src/server/db/user.ts";
import { giveConsent } from "../src/server/services/consents.ts";
import { FIRST_DAY } from "../src/server/services/input.ts";
import { referenceValues } from "../src/server/services/reference-values.ts";

/** Yürürlükteki metinlere verilen rıza. */
export const CONSENT = { adult: true, health_data: true, consent_version: CONSENT_VERSION, notice_version: NOTICE_VERSION } as const;

/**
 * Yeni hesabı, ilk açılışı bitirmiş bir kişininki yapar: rızası ve 19–30 yaş erkeğin 17 resmî hedefi vardır, kalori ve
 * makroları yoktur. Vitest'e bağlı değildir: betikler de kullanır.
 */
export async function settle(user: UserDb) {
  await giveConsent(user, CONSENT);
  await user.db.update(profile).set({ first_run_step: "done" }).where(mine(profile, user));
  const rows = referenceValues("male", 25).map((value) => ({ ...value, user_id: user.userId, valid_from: FIRST_DAY }));
  await user.db.insert(targets).values(rows).onConflictDoNothing();
}
