import { read, type UserData } from "../db/user.ts";
import { type DaySettings, dayOf } from "./day.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { getProfile } from "./profile.ts";

/** Araçların döndürdüğü veri biçiminin sürümü. Uyumsuz bir değişiklikte artırılır. */
export const SCHEMA_VERSION = 3;

export type Meta = DaySettings & { today: string; nutrients: Nutrient[]; schema_version: number };

export function getMeta(user: UserData, now: Date): Promise<Meta> {
  return read(user, async (user) => {
    const { time_zone, day_start } = await getProfile(user);
    return {
      time_zone,
      day_start,
      today: dayOf(now, { time_zone, day_start }),
      nutrients: await listNutrients(user.tx),
      schema_version: SCHEMA_VERSION,
    };
  });
}
