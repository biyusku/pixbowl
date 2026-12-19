import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Db } from "../db/client.ts";
import { type Food, searchFoods, searchFoodsInput } from "../services/foods.ts";
import { listNutrients } from "../services/nutrients.ts";
import { fitPage, macroValues, pageInfo, toMacros, withoutNulls } from "./shape.ts";
import { addTool } from "./tool.ts";

const foodFields = z.object({
  id: z.number(),
  name: z.string(),
  brand: z.string().optional(),
  aliases: z.array(z.string()).optional(),
  edible_ratio: z.number().optional(),
  default_portion_g: z.number().optional(),
  source: z.string(),
  verified: z.boolean(),
});

/** Besinler dışındaki bütün alanlar; boş olanlar yazılmaz. */
function toFoodFields(food: Food): z.input<typeof foodFields> {
  const { id, name, brand, aliases, edible_ratio, default_portion_g, source, verified } = food;
  return {
    id,
    name,
    source,
    verified,
    ...withoutNulls({ brand, aliases: aliases.length > 0 ? aliases : null, edible_ratio, default_portion_g }),
  };
}

export function registerFoodTools(server: McpServer, db: Db) {
  addTool(server, "search_foods", {
    scope: "nutrition:read",
    title: "Yiyecek ara",
    description: `Kullanıcının kişisel yiyecek kütüphanesinde arar. Yenen bir şeyi kaydetmeden önce çağrılır: yiyecek buradaysa log_entries'e food_id olarak id ve gram vermek yeter.

Büyük-küçük harf, Türkçe karakter ve ek farkı aranırken önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Boş liste hata değildir, yiyecek kütüphanede yok demektir: daha kısa bir adla aranabilir, upsert_food ile eklenebilir ya da serbest kayıt girilir.

macros_per_100g yenebilir 100 gramın değerleridir; null bilinmiyor demektir. include_nutrients: true verilirse yerine nutrients_per_100g gelir: bilinen bütün besinler, listede olmayan bilinmiyor.
edible_ratio yoksa kabuklu tartım (with_shell) bu yiyecekte kullanılamaz. Öteki boş alanlar da yazılmaz.
next_offset null değilse devamı vardır, offset olarak verilir.`,
    input: {
      ...searchFoodsInput.shape,
      include_nutrients: z.boolean("true ya da false olmalı").default(false).describe("Makrolar yerine bütün besinler"),
    },
    output: z.object({
      foods: z.array(
        foodFields.extend({
          macros_per_100g: macroValues.optional(),
          nutrients_per_100g: z.record(z.string(), z.number()).optional(),
        }),
      ),
      ...pageInfo,
    }),
    run: ({ include_nutrients, ...input }) => {
      const { foods, total } = searchFoods(db, input);
      const nutrients = listNutrients(db);
      const { rows, ...page } = fitPage(
        foods.map((food) => ({
          ...toFoodFields(food),
          ...(include_nutrients
            ? { nutrients_per_100g: food.nutrients_per_100g }
            : { macros_per_100g: toMacros(nutrients, food.nutrients_per_100g) }),
        })),
        { offset: input.offset, total },
      );
      return { foods: rows, ...page };
    },
  });
}
