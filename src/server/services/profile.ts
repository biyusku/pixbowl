import { eq } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { ACTIVITY_LEVELS, GOALS, profile, SEXES } from "../db/nutrition-schema.ts";
import { notEmpty, numberBetween, oneOf, parseInput, strictObject } from "./input.ts";
import { type WriteContext, write } from "./write.ts";

export type Profile = Omit<typeof profile.$inferSelect, "id">;

const PROFILE_ID = 1;

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const birthYear = `1900 ile bu yıl arasında tam sayı olmalı`;
const timeZone = "IANA saat dilimi olmalı, örnek: Europe/Istanbul";
const dayStart = '"SS:DD" biçiminde saat olmalı, örnek: 04:00';

/** Yalnızca verilen alanlar değişir. Beden bilgileri `null` ile silinebilir. */
export const updateProfileInput = strictObject({
  birth_year: z
    .int(birthYear)
    .min(1900, birthYear)
    .refine((year) => year <= new Date().getFullYear(), birthYear)
    .nullable(),
  sex: oneOf(SEXES).nullable(),
  // Aralıklar birim karışıklığını yakalar: 1.80 metre ya da 180 pound gibi.
  height_cm: numberBetween(100, 250).nullable(),
  weight_kg: numberBetween(25, 400).nullable(),
  activity_level: oneOf(ACTIVITY_LEVELS).nullable(),
  goal: oneOf(GOALS).nullable(),
  time_zone: z.string(timeZone).refine(isTimeZone, timeZone).describe("IANA adı, örnek: Europe/Istanbul"),
  day_start: z.string(dayStart).regex(/^([01]\d|2[0-3]):[0-5]\d$/, dayStart).describe("Günün başladığı yerel saat, SS:DD"),
})
  .partial()
  .refine(notEmpty, "en az bir alan içermeli");

export async function getProfile(db: Reader): Promise<Profile> {
  const [row] = await db.select().from(profile);
  if (!row) throw new Error("Profil satırı yok; tohum veri çalışmamış");
  const { id: _id, ...rest } = row;
  return rest;
}

/** Saat dilimi ve gün sınırı değişince eski kayıtların günü değişmez, yalnızca sonrakiler etkilenir. */
export async function updateProfile(
  db: Db,
  context: WriteContext,
  input: z.input<typeof updateProfileInput>,
): Promise<Profile> {
  const patch = parseInput(updateProfileInput, input);
  return write(db, context, "update_profile", input, async ({ tx, record }) => {
    const before = await getProfile(tx);
    await tx.update(profile).set(patch).where(eq(profile.id, PROFILE_ID));
    const after = await getProfile(tx);
    await record({ entity: "profile", entity_id: String(PROFILE_ID), action: "update", before, after });
    return after;
  });
}
