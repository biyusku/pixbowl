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
    description: `Kullanıcının kişisel yiyecek kütüphanesinde arar. Yenen bir şeyi kaydetmeden önce çağrılır: yiyecek buradaysa log_entries'e food_id olarak id ve gram vermek yeter.

Büyük-küçük harf, Türkçe karakter ve ek farkı aranırken önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Sıra: adı tam eşleşen, sonra son ve sık kayda girenler, sonra alfabetik. Boş liste hata değildir, yiyecek kütüphanede yok demektir: daha kısa bir adla aranabilir, upsert_foods ile eklenebilir ya da serbest kayıt girilir.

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
    description: `Kişisel kütüphaneye yiyecek ekler, var olanı düzeltir ya da çıkarır. Tek çağrıda 1-50 yiyecek; biri geçersizse hiçbiri yazılmaz. Takviye ve sık yenen öğün de yiyecektir: tableti ya da öğünü 1 porsiyondur.

Sormadan eklenir, kullanıcıya tek cümleyle söylenir: log_entries yanıtında save_to_library geldiğinde; etiketi okunmuş paketli ürün ilk kez kaydedildiğinde; kullanıcı "bunu sık yiyorum", "her zamanki" gibi bir şey söylediğinde. Bir kez yenen ev yemeği eklenmez.

- id yoksa yeni yiyecektir. Önce search_foods ile bakılır. Değerleri üç yoldan tam biriyle gelir:
  - nutrients_per_100g: etiket 100 gramı yazıyorsa. name ve source gerekir.
  - nutrients_per_portion: etiket porsiyonu ya da tableti yazıyorsa. name, source ve default_portion_g (tabletin gramı) gerekir; çevirmeyi sunucu yapar.
  - from_entries: yenmiş bir şey saklanacaksa kayıtlarının kimlikleri. Bir porsiyonu o kayıtların toplamıdır. Tek kayıtta adı kayıttan gelir, birkaç kayıtta name gerekir. Gramı bilinmeyen kayıt varsa default_portion_g gerekir, tahmini olabilir.
- id varsa yalnızca verilen alanlar değişir. Besinlerde de yalnızca verilenler değişir, null "bilinmiyor" yapar. aliases bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.
- removed: true kütüphaneden çıkarır, eski kayıtlar durur; false geri getirir.

Birimler get_meta'dadır. Bilinmeyen besin yazılmaz, olmadığı bilinen 0 yazılır (takviyede kalori ve makrolar).
edible_ratio kabuklu, çekirdekli ya da kemikli tartılan yiyecekte yenen paydır; bilinmiyorsa verilmez.

Yanıt: her yiyeceğin kısa satırı, bir porsiyonunun (porsiyon yoksa 100 gramının) makroları ve bu çağrıda verilen besinler. incomplete_nutrients, kayıtların hepsinde bilinmediği için bilinmiyor kalan besinlerdir. warnings hata değildir, yazma yapılmıştır; duplicate_food aynı ad ve markayla başka bir yiyeceğin kimliğini söyler ve kullanıcıya iletilir.`,
    input: upsertFoodsInput.shape,
    output: z.object({ ...foodsResult, warnings: writeResult.warnings, omitted_warnings: writeResult.omitted_warnings }),
    run: async (input, context) => {
      const { foods, warnings } = await upsertFoods(user, context, input);
      return { ...toFoodsResult(await listNutrients(user.db), input.foods, foods), ...toWarnings(warnings) };
    },
  });
}
