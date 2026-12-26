import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { upsertFoods, upsertFoodsInput } from "../services/food-writes.ts";
import { type Food, searchFoods, searchFoodsInput } from "../services/foods.ts";
import { listNutrients } from "../services/nutrients.ts";
import { fitPage, foodsResult, foodValues, macroValues, pageInfo, toFoodsResult, toMacros, toWarnings, withoutNulls, writeResult } from "./shape.ts";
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
    description: `Kullanıcının yiyecek kütüphanesinde arar. Bir şey kaydedilmeden ya da kütüphaneye eklenmeden önce çağrılır; yiyecek buradaysa log_entries'e food_id ve miktarı yeter.

Harf büyüklüğü, Türkçe karakter ve ek farkı önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Önce adı tam eşleşen, sonra son ve sık yenenler gelir. Boş liste "kütüphanede yok" demektir: daha kısa bir adla aranabilir ya da serbest kayıt girilir.

macros_per_100g yenebilir 100 gramın, macros_per_portion bir porsiyonun değerleridir; null olan ve nutrients_per_100g listesinde olmayan bilinmiyor demektir.
Boş alanlar yazılmaz; edible_ratio yoksa with_shell bu yiyecekte kullanılamaz. next_offset null değilse devamı vardır, offset olarak verilir.`,
    input: {
      ...searchFoodsInput.shape,
      include_nutrients: z.boolean("true ya da false olmalı").default(false).describe("Makrolar yerine bütün besinler"),
    },
    output: z.object({
      foods: z.array(
        foodFields.extend({
          macros_per_100g: macroValues.optional(),
          nutrients_per_100g: z.record(z.string(), z.number()).optional(),
          macros_per_portion: macroValues.optional(),
        }),
      ),
      ...pageInfo,
    }),
    run: async ({ include_nutrients, ...input }) => {
      const { foods, total } = await searchFoods(user, input);
      const nutrients = await listNutrients(user.db);
      const valuesOf = foodValues(nutrients);
      const { rows, ...page } = fitPage(
        foods.map((food) => {
          const { per100g, perPortion } = valuesOf(food);
          return {
            ...toFoodFields(food),
            ...(include_nutrients ? { nutrients_per_100g: per100g } : { macros_per_100g: toMacros(nutrients, per100g) }),
            ...(perPortion && { macros_per_portion: toMacros(nutrients, perPortion) }),
          };
        }),
        { offset: input.offset, total },
      );
      return { foods: rows, ...page };
    },
  });

  addTool(server, "upsert_foods", {
    scope: "nutrition:write",
    destructive: true,
    title: "Yiyecek ekle, düzelt ya da çıkar",
    description: `Kütüphaneye 1-50 yiyecek ekler, var olanı düzeltir ya da çıkarır; biri geçersizse hiçbiri yazılmaz. Takviye ve sık yenen öğün de yiyecektir: tableti ya da öğünü 1 porsiyondur.

Sormadan ekle, kullanıcıya tek cümleyle söyle: log_entries save_to_library verdiğinde; etiketi okunmuş paketli ürün ilk kez kaydedildiğinde; kullanıcı "bunu sık yiyorum", "her zamanki" gibi bir şey söylediğinde. Bir kez yenen ev yemeği eklenmez.

- id yoksa yeni yiyecektir, önce search_foods ile bakılır. Değerleri üç yoldan tam biriyle gelir:
  - nutrients_per_100g: etiket 100 gramı yazıyorsa. name ve source gerekir.
  - nutrients_per_portion: etiket porsiyonu ya da tableti yazıyorsa. name, source ve default_portion_g gerekir; çevirmeyi sunucu yapar.
  - from_entries: yenmiş kayıtların toplamı bir porsiyon olur; toplam birden çok porsiyonsa ("2 paket") portions: 2 verilir. Birkaç kayıtta name, gramı bilinmeyen kayıtta bir porsiyonun default_portion_g'si (tahmini olabilir) gerekir.
- id varsa yalnızca verilen alan ve besinler değişir; null "bilinmiyor" yapar, aliases bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.

Birimler get_meta'dadır. Bilinmeyen besin yazılmaz, olmadığı bilinen 0 yazılır.

Yanıtta incomplete_nutrients, kayıtların birinde bilinmediği için bilinmiyor kalan besinlerdir. warnings hata değildir, yazma yapılmıştır; duplicate_food aynı adlı başka bir yiyeceğin kimliğini söyler, kullanıcıya iletilir.`,
    input: upsertFoodsInput.shape,
    output: z.object({ ...foodsResult, warnings: writeResult.warnings, omitted_warnings: writeResult.omitted_warnings }),
    run: async (input, context) => {
      const { foods, warnings } = await upsertFoods(user, context, input);
      return { ...toFoodsResult(await listNutrients(user.db), input.foods, foods), ...toWarnings(warnings) };
    },
  });
}
