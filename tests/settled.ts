import { CONSENT_VERSION } from "../src/server/legal/consent.ts";
import { NOTICE_VERSION } from "../src/server/legal/notice.ts";
import type { UserDb } from "../src/server/db/user.ts";
import { giveConsent } from "../src/server/services/consents.ts";

/** Yürürlükteki metinlere verilen rıza. */
export const CONSENT = { adult: true, health_data: true, consent_version: CONSENT_VERSION, notice_version: NOTICE_VERSION } as const;

/** Yeni hesabı, ilk açılışı bitirmiş bir kişininki yapar. Vitest'e bağlı değildir: betikler de kullanır. */
export async function settle(user: UserDb) {
  await giveConsent(user, CONSENT);
}
