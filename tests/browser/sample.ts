import { openDatabase } from "../../src/server/db/client.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { createFood } from "../../src/server/services/foods.ts";

const claude = { actor: "claude" } as const;

/**
 * Tarayıcı testlerinde Claude'un yaptığı yazmaların yerine geçer: çalışan sunucunun veritabanına,
 * aynı servislerle yazar.
 */
export function asClaude(databasePath: string) {
  const { db, sqlite } = openDatabase(databasePath);
  return {
    db,
    addFoods: (...foods: Parameters<typeof createFood>[2][]) => foods.map((food) => createFood(db, claude, food).food),
    addEntries: (...entries: Parameters<typeof createEntries>[2]["entries"]) => createEntries(db, claude, { entries }).entries,
    close: () => sqlite.close(),
  };
}
