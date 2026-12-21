import type { Reader } from "../db/client.ts";
import { type DaySettings, dayOf } from "./day.ts";
import { listNutrients, type Nutrient } from "./nutrients.ts";
import { getProfile } from "./profile.ts";

/** Araçların döndürdüğü veri biçiminin sürümü. Uyumsuz bir değişiklikte artırılır. */
export const SCHEMA_VERSION = 3;

export type Meta = DaySettings & { today: string; nutrients: Nutrient[]; schema_version: number };

export function getMeta(db: Reader, now: Date): Meta {
  const { time_zone, day_start } = getProfile(db);
  return {
    time_zone,
    day_start,
    today: dayOf(now, { time_zone, day_start }),
    nutrients: listNutrients(db),
    schema_version: SCHEMA_VERSION,
  };
}
