import { openPool } from "../../src/server/db/client.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { type Food } from "../../src/server/services/foods.ts";
import { saveFood } from "../foods.ts";

const claude = { actor: "claude" } as const;

/**
 * Tarayıcı testlerinde Claude'un yaptığı yazmaların yerine geçer: çalışan sunucunun veritabanına,
 * aynı servislerle, sitede oturumu açık olan kişinin hesabına yazar.
 */
export function asClaude({ databaseUrl, userId }: { databaseUrl: string; userId: string }) {
  const me: UserDb = { db: openPool(databaseUrl, { max: 2 }), userId };
  return {
    me,
    async addFoods(...foods: Parameters<typeof saveFood>[2][]) {
      const added: Food[] = [];
      for (const food of foods) added.push((await saveFood(me, claude, food)).food);
      return added;
    },
    addEntries: async (...entries: Parameters<typeof createEntries>[2]["entries"]) => (await createEntries(me, claude, { entries })).entries,
    close: () => me.db.$client.end(),
  };
}
