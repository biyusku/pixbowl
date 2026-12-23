import { OWNER_ID } from "../../src/server/auth/auth.ts";
import { openPool } from "../../src/server/db/client.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { createFood, type Food } from "../../src/server/services/foods.ts";

const claude = { actor: "claude" } as const;

/**
 * Tarayıcı testlerinde Claude'un yaptığı yazmaların yerine geçer: çalışan sunucunun veritabanına,
 * aynı servislerle, sitenin sahibi olarak yazar.
 */
export function asClaude(databaseUrl: string) {
  const me: UserDb = { db: openPool(databaseUrl, { max: 2 }), userId: OWNER_ID };
  return {
    me,
    async addFoods(...foods: Parameters<typeof createFood>[2][]) {
      const added: Food[] = [];
      for (const food of foods) added.push((await createFood(me, claude, food)).food);
      return added;
    },
    addEntries: async (...entries: Parameters<typeof createEntries>[2]["entries"]) => (await createEntries(me, claude, { entries })).entries,
    close: () => me.db.$client.end(),
  };
}
