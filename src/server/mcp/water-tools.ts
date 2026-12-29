import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { clockTime } from "../services/day.ts";
import { getProfile } from "../services/profile.ts";
import { remainingOf } from "../services/totals.ts";
import { type Drink, logWater, logWaterInput } from "../services/water.ts";
import { nutrientLine, withoutNulls } from "./shape.ts";
import { addTool } from "./tool.ts";

/** Günün su kayıtları; saati bilinmeyende `time` yoktur. */
export const drinkLines = {
  drinks: z.array(z.object({ id: z.number(), time: z.string().optional(), amount_ml: z.number() })),
  omitted_drinks: z.number().optional(),
};

/** Bir yanıtta en çok bu kadar su kaydı yazılır, günlere eşit bölünür. Bir çağrıda eklenen 20 kayıt her durumda sığar. */
const MAX_LINES = 420;
const MAX_LINES_PER_DAY = 100;

/** Günün kayıtları saat sırasıyla. Sığmazsa son yazılanlar kalır: yeni eklenenin kimliği yanıtta bulunsun. */
export async function drinkWriter(user: UserDb, days = 1) {
  const { time_zone } = await getProfile(user);
  const limit = Math.min(MAX_LINES_PER_DAY, Math.floor(MAX_LINES / days));
  return (drinks: Drink[]): z.input<z.ZodObject<typeof drinkLines>> => {
    const rest = drinks.length - limit;
    const oldest = rest > 0 ? new Set(drinks.map(({ id }) => id).sort((a, b) => a - b).slice(0, rest)) : new Set();
    return {
      drinks: drinks
        .filter(({ id }) => !oldest.has(id))
        .map(({ id, drunk_at, amount_ml }) => ({ id, ...(drunk_at !== null && { time: clockTime(new Date(drunk_at), time_zone) }), amount_ml })),
      ...(rest > 0 && { omitted_drinks: rest }),
    };
  };
}

export function registerWaterTools(server: McpServer, user: UserDb) {
  addTool(server, "log_water", {
    scope: "nutrition:write",
    destructive: true,
    title: "Su ekle ya da sil",
    description: `İçilen suyu ekler (drinks), yanlış ekleneni siler (remove); biri geçersizse hiçbiri yazılmaz. Düzeltmek için aynı çağrıda yanlışı silinip doğrusu eklenir.

İçme suyu ve maden suyu buraya yazılır, log_entries'e değil. Çay, kahve, ayran ve öteki içecekler buraya yazılmaz, onların yeri log_entries'tir. Miktar söylenmediyse bardak 250, küçük şişe 500 ml sayılır ve bu kullanıcıya söylenir.

Yanıt: etkilenen her günün toplamı, hedef varsa hedefi ve kalanı (aşıldıysa eksi), o günün su kayıtları. total_ml null ise o gün su yazılmamıştır.`,
    input: logWaterInput.shape,
    output: z.object({
      days: z.array(
        z.object({
          date: z.string(),
          total_ml: z.number().nullable(),
          target: nutrientLine.shape.target,
          remaining_ml: z.number().optional(),
          ...drinkLines,
        }),
      ),
      warnings: z.array(z.string()).optional(),
    }),
    run: async (input, context) => {
      const { days, warnings } = await logWater(user, context, input);
      const lines = await drinkWriter(user, days.length);
      return {
        days: days.map(({ date, nutrient, drinks }) => ({
          date,
          total_ml: nutrient.total,
          ...withoutNulls({
            target: nutrient.target && { amount: nutrient.target.amount, type: nutrient.target.type },
            remaining_ml: remainingOf(nutrient),
          }),
          ...lines(drinks),
        })),
        ...(warnings.length > 0 && { warnings: warnings.map(({ message }) => message) }),
      };
    },
  });
}
