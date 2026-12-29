import { setTargets } from "../../src/server/services/targets.ts";
import { logWater } from "../../src/server/services/water.ts";
import type { asClaude } from "./sample.ts";

type Claude = ReturnType<typeof asClaude>;
type Target = [key: string, amount: number | null, type: "min" | "max" | "around", from: string];

export const goals = (claude: Claude, ...targets: Target[]) =>
  setTargets(claude.me, { actor: "claude" }, {
    targets: targets.map(([nutrient_key, amount, type, valid_from]) => ({ nutrient_key, amount, type, valid_from })) as never,
  });

/** O güne saatsiz tek öğün. */
export const eat = (claude: Claude, day: string, nutrients: Record<string, number>, extra: object = {}) =>
  claude.addEntries({ eaten_at: day, meal: "lunch", name: "Öğün", source: "database", confidence: "medium", nutrients, ...extra } as never);

/** O güne saatsiz su. */
export const drink = (claude: Claude, day: string, ...amounts: number[]) =>
  logWater(claude.me, { actor: "claude" }, { drinks: amounts.map((amount_ml) => ({ amount_ml, day })) });

/** Kaydı ve hedefi olmayan boş bir veritabanına döner. */
export const clear = (claude: Claude) => claude.me.db.$client.query("delete from entry_nutrients; delete from entries; delete from targets; delete from water");
