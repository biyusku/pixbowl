import type { Reader } from "../db/client.ts";
import { profile } from "../db/nutrition-schema.ts";

export type Profile = Omit<typeof profile.$inferSelect, "id">;

export function getProfile(db: Reader): Profile {
  const row = db.select().from(profile).get();
  if (!row) throw new Error("Profil satırı yok; tohum veri çalışmamış");
  const { id: _id, ...rest } = row;
  return rest;
}
