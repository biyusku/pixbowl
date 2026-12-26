import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { PERIODS } from "../services/period.ts";
import { getSummary, getSummaryInput, type Summary } from "../services/summary.ts";
import type { NutrientSummary } from "../services/totals.ts";
import { nutrientLine, toNutrientLine } from "./shape.ts";
import { STATUS_MEANING, TARGET_TYPE_MEANING } from "../services/status.ts";
import { addTool } from "./tool.ts";

const summaryLine = nutrientLine.extend({
  daily_average: z.number().nullable().optional(),
  target: nutrientLine.shape.target.unwrap().extend({ valid_from: z.string().optional() }).optional(),
});

/** Tek günde ortalama toplamla aynıdır, yazılmaz. Hedefin başlangıcı yalnızca dönem içinde değiştiyse yazılır. */
function toSummaryLine(
  nutrient: NutrientSummary,
  { period, date_from }: Pick<Summary, "period" | "date_from">,
): z.input<typeof summaryLine> {
  const { target, ...line } = toNutrientLine(nutrient, period === "day");
  const valid_from = nutrient.target?.valid_from;
  const changed = period !== "day" && valid_from !== undefined && valid_from > date_from;
  return {
    ...line,
    ...(period !== "day" && { daily_average: nutrient.daily_average }),
    ...(target && { target: { ...target, ...(changed && { valid_from }) } }),
  };
}

export function registerSummaryTools(server: McpServer, user: UserDb) {
  addTool(server, "get_summary", {
    scope: "nutrition:read",
    title: "Gün, hafta ya da ay özeti",
    description: `Bir günün, haftanın (pazartesiden pazara) ya da takvim ayının besin toplamlarını hedeflerle karşılaştırır. "Bugün ne durumdayım", "bu hafta ortalamam" gibi sorular için; tek tek kayıtlar list_entries'tedir.

- total: dönemin toplamı. daily_average: kayıtlı gün ortalaması (takvim günü değil, logged_days); yalnızca hafta ve ayda yazılır.
- entries_with_data entry_count'tan küçükse bazı kayıtlarda o besin bilinmiyordur, gerçek toplam daha yüksek olabilir.
- no_data: dönemde hiçbir kayıtta verisi olmayan besinler. Bilinmiyor demektir, sıfır değil.
- target günlük hedeftir; type ${TARGET_TYPE_MEANING}. Yoksa hedef konmamıştır. target_percent ve status günlük ortalamaya göredir. Durumlar: ${STATUS_MEANING}.
- remaining: hedef eksi total, hedef aşıldıysa eksi; yalnızca günde yazılır. entries_with_data eksikse gerçek kalan daha azdır.
- Hedefler target_date gününden okunur; target.valid_from yazılıysa hedef dönem içinde o gün değişmiştir.
- low_confidence_energy: kalorinin düşük güvenli tahminlerden gelen kısmı.`,
    input: getSummaryInput.shape,
    output: z.object({
      period: z.enum(PERIODS),
      date_from: z.string(),
      date_to: z.string(),
      logged_days: z.number(),
      entry_count: z.number(),
      target_date: z.string(),
      low_confidence_energy: z.object({ amount: z.number().nullable(), percent: z.number().nullable() }),
      nutrients: z.array(summaryLine),
      no_data: z.array(z.string()),
    }),
    run: async (input) => {
      // Öğün toplamları sitenin öğün başlıkları içindir; Claude öğünü list_entries'ten görür.
      const { nutrients, meals: _meals, ...summary } = await getSummary(user, input);
      const known = nutrients.filter((nutrient) => nutrient.total !== null);
      return {
        ...summary,
        nutrients: known.map((nutrient) => toSummaryLine(nutrient, summary)),
        no_data: nutrients.filter((nutrient) => nutrient.total === null).map(({ key }) => key),
      };
    },
  });
}
