import * as z from "zod";
import { mine, read, type UserData, type UserDb, withoutOwner } from "../db/user.ts";
import { ACTIVITY_LEVELS, GOALS, profile, SEXES } from "../db/nutrition-schema.ts";
import { notEmpty, numberBetween, oneOf, parseInput, strictObject } from "./input.ts";
import { type WriteContext, write } from "./write.ts";

export type Profile = Omit<typeof profile.$inferSelect, "user_id" | "first_run_step">;
const { first_run_step: _firstRunStep, ...PROFILE_FIELDS } = withoutOwner(profile);

/** Profil kullanıcı başına tektir; geçmişteki satır numarası hep budur. */
const PROFILE_ID = "1";

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const FIRST_BIRTH_YEAR = 1900;
/** 18 yaşından küçük olduğu kesin olmayan son doğum yılı. Yılbaşında gününe ilk giren saat dilimine bakılır. */
export const lastBirthYear = (now = new Date()) => new Date(now.getTime() + 14 * 60 * 60 * 1000).getUTCFullYear() - 18;
const birthYear = () => `${FIRST_BIRTH_YEAR} ile ${lastBirthYear()} arasında tam sayı olmalı (yalnızca 18 yaşından büyükler içindir)`;
const timeZone = "IANA saat dilimi olmalı, örnek: Europe/Istanbul";
const dayStart = '"SS:DD" biçiminde saat olmalı, örnek: 04:00';

/** Yalnızca verilen alanlar değişir. Beden bilgileri `null` ile silinebilir. */
export const updateProfileInput = strictObject({
  birth_year: z
    .int({ error: birthYear })
    .min(FIRST_BIRTH_YEAR, { error: birthYear })
    .refine((year) => year <= lastBirthYear(), { error: birthYear })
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

export const getProfile = (user: UserData): Promise<Profile> =>
  read(user, async (user) => {
    const [row] = await user.tx.select(PROFILE_FIELDS).from(profile).where(mine(profile, user));
    if (!row) throw new Error("Kullanıcının profil satırı yok");
    return row;
  });

/** Saat dilimi ve gün sınırı değişince eski kayıtların günü değişmez, yalnızca sonrakiler etkilenir. */
export async function updateProfile(
  user: UserDb,
  context: WriteContext,
  input: z.input<typeof updateProfileInput>,
): Promise<Profile> {
  const patch = parseInput(updateProfileInput, input);
  return write(user, context, "update_profile", input, async ({ user, record }) => {
    const before = await getProfile(user);
    await user.tx.update(profile).set(patch).where(mine(profile, user));
    const after = await getProfile(user);
    await record({ entity: "profile", entity_id: PROFILE_ID, action: "update", before, after });
    return after;
  });
}
