import type { NutrientSummary, Summary } from "../api.ts";

/*
 * Tanıtımdaki örnek yazışma ve gün; hiçbir hesabın verisi değildir, sunucudan okunmaz. Yüzdeler ve durumlar elle
 * yazılıdır, sunucunun kuralıyla aynı olduklarını tests/web/intro-sample.test.ts denetler.
 */

export const MESSAGE = "Öğlen bir kase mercimek çorbası, 200 gram tavuk göğsü ve bir dilim ekmek yedim";
export const REPLY = "Kaydettim. Öğle yemeğin 615\u00a0kcal, 76\u00a0g protein. Bugünkü protein hedefinin %81’i tamam.";

type Sample = Pick<NutrientSummary, "key" | "name" | "unit" | "decimals" | "status"> & { total: number; amount: number; type: "min" | "around"; percent: number };

const nutrient = ({ total, amount, type, percent, ...rest }: Sample): NutrientSummary => ({
  ...rest,
  group: "macro",
  total,
  daily_average: total,
  entries_with_data: 1,
  target: { amount, type, valid_from: "2026-01-01" },
  target_percent: percent,
  met_range: type === "around" ? { from: 90, to: 110 } : null,
});

export const SAMPLE_DAY: Pick<Summary, "nutrients" | "entry_count"> = {
  entry_count: 1,
  nutrients: [
    nutrient({ key: "energy", name: "Kalori", unit: "kcal", decimals: 0, total: 1480, amount: 2100, type: "around", percent: 70, status: "neutral" }),
    nutrient({ key: "protein", name: "Protein", unit: "g", decimals: 0, total: 97, amount: 120, type: "min", percent: 81, status: "neutral" }),
    nutrient({ key: "carbs", name: "Karbonhidrat", unit: "g", decimals: 0, total: 142, amount: 209, type: "around", percent: 68, status: "neutral" }),
    nutrient({ key: "fat", name: "Yağ", unit: "g", decimals: 0, total: 32, amount: 70, type: "around", percent: 46, status: "low" }),
    nutrient({ key: "fiber", name: "Lif", unit: "g", decimals: 0, total: 19, amount: 25, type: "min", percent: 76, status: "neutral" }),
  ],
};

export const COVERAGE = "Vitaminler ve mineraller de var: 24 besin, yaşına ve cinsiyetine göre hedeflerle.";
