import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import {
  createFood,
  type createFoodInput,
  type Food,
  searchFoods,
  searchFoodsInput,
  updateFood,
  updateFoodInput,
} from "../services/foods.ts";
import { listNutrients } from "../services/nutrients.ts";
import { fitPage, macroValues, pageInfo, toMacros, toWarnings, withoutNulls, writeResult } from "./shape.ts";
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

export function registerFoodTools(server: McpServer, user: UserDb) {
  addTool(server, "search_foods", {
    scope: "nutrition:read",
    title: "Yiyecek ara",
    description: `Kullanıcının kişisel yiyecek kütüphanesinde arar. Yenen bir şeyi kaydetmeden önce çağrılır: yiyecek buradaysa log_entries'e food_id olarak id ve gram vermek yeter.

Büyük-küçük harf, Türkçe karakter ve ek farkı aranırken önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Sıra: adı tam eşleşen, sonra son ve sık kayda girenler, sonra alfabetik. Boş liste hata değildir, yiyecek kütüphanede yok demektir: daha kısa bir adla aranabilir, upsert_food ile eklenebilir ya da serbest kayıt girilir.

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
    run: async ({ include_nutrients, ...input }) => {
      const { foods, total } = await searchFoods(user, input);
      const nutrients = await listNutrients(user.db);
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

  addTool(server, "upsert_food", {
    scope: "nutrition:write",
    destructive: true,
    title: "Yiyecek ekle ya da düzelt",
    description: `Kişisel kütüphaneye yiyecek ekler ya da var olanı düzeltir. Sık yenen, etiketi ya da değerleri bilinen yiyecekler içindir; bir kez yenen için serbest kayıt yeter.

- id yoksa yeni yiyecek eklenir: name, source ve nutrients_per_100g gerekir. Önce search_foods ile bakılır.
- id varsa o yiyecek güncellenir ve yalnızca verilen alanlar değişir. Besinlerde de yalnızca verilenler değişir, null "bilinmiyor" yapar. aliases bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.

nutrients_per_100g 100 GRAM yenebilir kısmın değerleridir, porsiyonun değil: 30 gramlık porsiyonu 150 kcal olan yiyecekte energy 500 yazılır. Birimler get_meta'dadır. Bilinmeyen besin hiç yazılmaz; 0 "bu yiyecekte yok" demektir ve olmadığı bilinen değer 0 yazılır (sade kahvede protein, takviyede kalori ve makrolar), yoksa bu yiyecekten yapılan her kayıt günün toplamını "eksik veri" gösterir.
edible_ratio kabuklu, çekirdekli ya da kemikli tartılan yiyecekte yenen paydır; bilinmiyorsa verilmez.

Yanıt: yiyeceğin son hali. warnings hata değildir, yazma yapılmıştır. duplicate_food aynı ad ve markayla başka bir yiyeceğin kimliğini söyler; kullanıcıya iletilir.`,
    input: { ...updateFoodInput.shape, id: updateFoodInput.shape.id.optional().describe("Güncellenecek yiyecek. Verilmezse yeni eklenir") },
    output: z.object({
      food: foodFields.extend({ nutrients_per_100g: z.record(z.string(), z.number()) }),
      warnings: writeResult.warnings,
      omitted_warnings: writeResult.omitted_warnings,
    }),
    run: async ({ id, ...fields }, context) => {
      // Yeni yiyecekte zorunlu alanları createFood denetler; eksikse hangisi olduğunu o söyler.
      const { food, warnings } =
        id === undefined
          ? await createFood(user, context, fields as z.input<typeof createFoodInput>)
          : await updateFood(user, context, { id, ...fields });
      return { food: { ...toFoodFields(food), nutrients_per_100g: food.nutrients_per_100g }, ...toWarnings(warnings) };
    },
  });
}
