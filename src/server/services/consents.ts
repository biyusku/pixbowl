import * as z from "zod";
import { consents } from "../db/nutrition-schema.ts";
import { mine, type UserData, type UserDb, withoutOwner, writeAs } from "../db/user.ts";
import { CONSENT_VERSION } from "../legal/consent.ts";
import { NOTICE_VERSION } from "../legal/notice.ts";
import { problem, ServiceError } from "./errors.ts";
import { parseInput, requiredText, strictObject } from "./input.ts";

/** given: yürürlükteki metinlere. outdated: eskisine, metin sonra değişmiş. none: hiç verilmemiş. */
export type ConsentState = "given" | "outdated" | "none";

const CURRENT = { consent_version: CONSENT_VERSION, notice_version: NOTICE_VERSION };

/** Her istekte çalışır; işlem açmadan tek sorgudur. */
export const readConsents = (user: UserData) =>
  ("tx" in user ? user.tx : user.db).select(withoutOwner(consents)).from(consents).where(mine(consents, user)).orderBy(consents.given_at);

/**
 * Sağlık verisi yalnızca açık rızayla işlenir (6698 sayılı Kanun m. 6). Kişisel veri veren iki kapı, site uçları ve MCP,
 * her istekte buna bakar; `given` değilse hiçbir servis çalışmaz.
 */
export async function consentState(user: UserData): Promise<ConsentState> {
  const rows = await readConsents(user);
  const current = rows.some((row) => row.consent_version === CURRENT.consent_version && row.notice_version === CURRENT.notice_version);
  return current ? "given" : rows.length > 0 ? "outdated" : "none";
}

const checked = z.literal(true, "işaretlenmiş olmalı");
/** İki beyan ayrı ayrı gelir. Sürümler sayfada görünen metinlerinkidir. */
export const giveConsentInput = strictObject({
  adult: checked,
  health_data: checked,
  consent_version: requiredText(50),
  notice_version: requiredText(50),
});

/** Rızayı yazar. Eski sürüme verilmiş olan durur; aynı metne ikinci kez verilen ilk zamanını korur. */
export async function giveConsent(user: UserDb, input: z.input<typeof giveConsentInput>, now = new Date()): Promise<void> {
  const given = parseInput(giveConsentInput, input);
  // Sayfa açıkken metin değişmiş olabilir: kişinin görmediği metne rıza yazılmaz.
  for (const field of ["consent_version", "notice_version"] as const) {
    if (given[field] === CURRENT[field]) continue;
    throw new ServiceError("conflict", [problem({ field, received: given[field], expected: "yürürlükteki metnin sürümü olmalı" })]);
  }
  await writeAs(user, ({ tx, userId }) =>
    tx.insert(consents).values({ user_id: userId, ...CURRENT, given_at: now.toISOString() }).onConflictDoNothing(),
  );
}
