import { eq } from "drizzle-orm";
import type * as z from "zod";
import { foods } from "../db/nutrition-schema.ts";
import { mine, type UserDb } from "../db/user.ts";
import { notFound, problem, ServiceError } from "./errors.ts";
import { type Food, readFoods } from "./foods.ts";
import { parseInput, rowId, strictObject } from "./input.ts";
import { type WriteContext, write } from "./write.ts";

export const foodIdInput = strictObject({ id: rowId });
type FoodId = z.input<typeof foodIdInput>;

/** Kütüphaneden çıkarır: aramadan düşer, yeni kayıt girilemez. Satır durur, ondan yapılmış kayıtlar değişmez. */
export const deleteFood = (user: UserDb, context: WriteContext, input: FoodId) => setRemoved(user, context, input, true);
export const restoreFood = (user: UserDb, context: WriteContext, input: FoodId) => setRemoved(user, context, input, false);

async function setRemoved(user: UserDb, context: WriteContext, input: FoodId, removed: boolean): Promise<{ food: Food }> {
  const { id } = parseInput(foodIdInput, input);
  return write(user, context, removed ? "delete_food" : "restore_food", input, async ({ user, now, record }) => {
    const [before] = await readFoods(user, [id]);
    if (!before) throw notFound("yiyecek", "id", id);
    if ((before.deleted_at !== null) === removed) {
      const expected = removed ? "kütüphanede duran bir yiyecek olmalı; bu yiyecek zaten çıkarılmış" : "kütüphaneden çıkarılmış bir yiyecek olmalı";
      throw new ServiceError("conflict", [problem({ field: "id", received: id, expected })]);
    }
    const food = { ...before, deleted_at: removed ? now.toISOString() : null };
    await user.tx.update(foods).set({ deleted_at: food.deleted_at }).where(mine(foods, user, eq(foods.id, id)));
    await record({ entity: "food", entity_id: String(id), action: removed ? "delete" : "restore", before, after: food });
    return { food };
  });
}
