import { openPool } from "../../src/server/db/client.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { createFood, type Food } from "../../src/server/services/foods.ts";

const claude = { actor: "claude" } as const;

/**
 * Tarayıcı testlerinde Claude'un yaptığı yazmaların yerine geçer: çalışan sunucunun veritabanına,
 * aynı servislerle yazar.
 */
export function asClaude(databaseUrl: string) {
  const db = openPool(databaseUrl, { max: 2 });
  return {
    db,
    async addFoods(...foods: Parameters<typeof createFood>[2][]) {
      const added: Food[] = [];
      for (const food of foods) added.push((await createFood(db, claude, food)).food);
      return added;
    },
    addEntries: async (...entries: Parameters<typeof createEntries>[2]["entries"]) => (await createEntries(db, claude, { entries })).entries,
    close: () => db.$client.end(),
  };
}
