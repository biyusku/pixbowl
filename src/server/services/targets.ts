import { asc, lte } from "drizzle-orm";
import type * as z from "zod";
import type { Reader } from "../db/client.ts";
import { targets } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { isoDate, parseInput, strictObject } from "./input.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { getProfile } from "./profile.ts";

export type Target = { amount: number; type: "min" | "max"; valid_from: string };

/** Verilen günde geçerli hedefler, besin anahtarına göre. Hedefsiz besin listede yoktur. */
export function targetsOn(db: Reader, day: string): Map<string, Target> {
  const rows = db.select().from(targets).where(lte(targets.valid_from, day)).orderBy(asc(targets.valid_from)).all();
  const current = new Map<string, Target>();
  for (const { nutrient_key, amount, type, valid_from } of rows) {
    // Tarih sırasıyla gelir: sonraki satır öncekinin yerine geçer, boş miktar hedefi kaldırır.
    if (amount === null) current.delete(nutrient_key);
    else current.set(nutrient_key, { amount, type, valid_from });
  }
  return current;
}

export const getTargetsInput = strictObject({ date: isoDate.optional().describe("Verilmezse bugün") });

export type TargetList = { date: string; targets: (Nutrient & { target: Target | null })[] };

/** Bütün besinler, o günkü hedefleriyle. Hedefsiz besinde `target` null'dır. */
export function getTargets(db: Reader, input: z.input<typeof getTargetsInput> = {}, now = new Date()): TargetList {
  const { date = dayOf(now, getProfile(db)) } = parseInput(getTargetsInput, input);
  const current = targetsOn(db, date);
  return {
    date,
    targets: listNutrients(db).map((nutrient) => ({ ...nutrient, target: current.get(nutrient.key) ?? null })),
  };
}
