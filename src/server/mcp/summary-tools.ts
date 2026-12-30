import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { PERIODS } from "../services/period.ts";
import { getSummary, getSummaryInput, type Summary } from "../services/summary.ts";
import type { NutrientSummary } from "../services/totals.ts";
import { nutrientLine, toNutrientLine } from "./shape.ts";
import { STATUS_MEANING } from "../services/status.ts";
import { addTool } from "./tool.ts";
import { isWater } from "../services/water-nutrient.ts";
import { drinkLines, drinkWriter } from "./water-tools.ts";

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
    description: `Bir günün, haftanın (pazartesiden pazara) ya da takvim ayının besin toplamlarını hedeflerle karşılaştırır.

- daily_average kayıtlı günlerin (logged_days) ortalamasıdır, takvim gününün değil; haftada ve ayda yazılır.
- entries_with_data entry_count'tan küçükse toplam eksiktir: gerçek toplam daha yüksek, gerçek kalan daha az olabilir.
- no_data: verisi hiçbir kayıtta olmayan besinler. Bilinmiyor demektir, sıfır değil.
- water'ın toplamı log_water kayıtlarındandır, hiç eksik olmaz; ortalaması su yazılan günlerindir. drinks o günün su kayıtlarıdır, haftada ve ayda yazılmaz.
- target günlük hedeftir (type'ın anlamı set_targets'ta), yoksa hedef konmamıştır. target_percent ve status günlük ortalamaya göredir; ${STATUS_MEANING}.
- remaining: hedef eksi total, hedef aşıldıysa eksi; yalnızca günde yazılır.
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
      drinks: drinkLines.drinks.optional(),
      omitted_drinks: drinkLines.omitted_drinks,
    }),
    run: async (input) => {
      // Öğün toplamları sitenin öğün başlıkları içindir; asistan öğünü list_entries'ten görür.
      const { nutrients, meals: _meals, water, ...summary } = await getSummary(user, input);
      const known = nutrients.filter((nutrient) => nutrient.total !== null);
      return {
        ...summary,
        nutrients: known.map((nutrient) => toSummaryLine(nutrient, summary)),
        no_data: nutrients.filter((nutrient) => nutrient.total === null).map(({ key }) => key),
        ...(water && water.drinks.length > 0 && nutrients.some(isWater) && (await drinkWriter(user))(water.drinks)),
      };
    },
  });
}
