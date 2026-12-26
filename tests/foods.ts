import type { UserDb } from "../src/server/db/user.ts";
import type { Warning } from "../src/server/services/errors.ts";
import { upsertFoods, type WrittenFood } from "../src/server/services/food-writes.ts";
import type { WriteContext } from "../src/server/services/write.ts";

export type FoodInput = Parameters<typeof upsertFoods>[2]["foods"][number];

/** Tek yiyeceklik `upsertFoods`: testlerin çoğu bir yiyecek ekler ya da düzeltir. */
export async function saveFood(user: UserDb, context: WriteContext, food: FoodInput): Promise<{ food: WrittenFood; warnings: Warning[] }> {
  const { foods, warnings } = await upsertFoods(user, context, { foods: [food] });
  return { food: foods[0] as WrittenFood, warnings };
}
