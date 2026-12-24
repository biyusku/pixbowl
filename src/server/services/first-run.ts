import type * as z from "zod";
import { eq } from "drizzle-orm";
import { FIRST_RUN_STEPS, profile } from "../db/nutrition-schema.ts";
import { mine, type UserData, type UserDb } from "../db/user.ts";
import { oneOf, parseInput, strictObject } from "./input.ts";

export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number];

/** Kişinin ilk açılışta sıradaki sayfası; bitirdiyse "done". Her sayfa açılışında sorulur, işlem açmadan tek sorgudur. */
export async function firstRunStep(user: UserData): Promise<FirstRunStep> {
  const [row] = await ("tx" in user ? user.tx : user.db).select({ step: profile.first_run_step }).from(profile).where(mine(profile, user));
  if (!row) throw new Error("Kullanıcının profil satırı yok");
  return row.step;
}

export const finishStepInput = strictObject({ step: oneOf(FIRST_RUN_STEPS) });

/**
 * Sayfayı bitirir ya da geçer; sıradakine geçilir. Biten sayfa bir daha gelmez: yinelenen istek ve geride kalmış bir
 * sekme kişiyi geri götürmez.
 */
export async function finishStep(user: UserDb, input: z.input<typeof finishStepInput>): Promise<void> {
  const { step } = parseInput(finishStepInput, input);
  const next = FIRST_RUN_STEPS[FIRST_RUN_STEPS.indexOf(step) + 1];
  if (next) await user.db.update(profile).set({ first_run_step: next }).where(mine(profile, user, eq(profile.first_run_step, step)));
}
