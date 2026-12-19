import { type DaySettings, dayOf } from "./day.ts";

/** Parça 2'de `profile` tablosuna taşınacak. */
export const DAY_SETTINGS: DaySettings = { timeZone: "Europe/Istanbul", dayStart: "04:00" };

/** Araçların döndürdüğü veri biçiminin sürümü. Uyumsuz bir değişiklikte artırılır. */
export const SCHEMA_VERSION = 1;

export type Meta = DaySettings & { today: string; schemaVersion: number };

export function getMeta(now: Date): Meta {
  return { ...DAY_SETTINGS, today: dayOf(now, DAY_SETTINGS), schemaVersion: SCHEMA_VERSION };
}
