import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { TARGET_TYPES } from "../db/nutrition-schema.ts";
import { getTargets, getTargetsInput, setTargets, setTargetsInput, type TargetList } from "../services/targets.ts";
import { STATUS_MEANING, TARGET_TYPE_MEANING } from "../services/status.ts";
import { addTool } from "./tool.ts";

const targetList = {
  date: z.string(),
  targets: z.array(
    z.object({
      key: z.string(),
      unit: z.string(),
      amount: z.number(),
      type: z.enum(TARGET_TYPES),
      valid_from: z.string(),
    }),
  ),
  without_target: z.array(z.string()),
};

function toTargetList({ date, targets }: TargetList) {
  return {
    date,
    targets: targets.flatMap(({ key, unit, target }) => (target ? [{ key, unit, ...target }] : [])),
    without_target: targets.filter(({ target }) => !target).map(({ key }) => key),
  };
}

export function registerTargetTools(server: McpServer, user: UserDb) {
  addTool(server, "get_targets", {
    scope: "nutrition:read",
    title: "Günlük hedefler",
    description:
      `Verilen günde geçerli günlük hedefleri verir. type ${TARGET_TYPE_MEANING}; ` +
      "valid_from hedefin başladığı gündür. without_target hedefi olmayan besinlerdir. " +
      "Yenenlerin hedefe oranı için get_summary kullanılır.",
    input: getTargetsInput.shape,
    output: z.object(targetList),
    run: async (input) => toTargetList(await getTargets(user, input)),
  });

  addTool(server, "set_targets", {
    scope: "nutrition:write",
    destructive: true,
    title: "Hedefleri değiştir",
    description: `Bir ya da birden çok günlük hedefi bir tarihten itibaren değiştirir; biri geçersizse hiçbiri yazılmaz. Verilmeyen besinlerin hedefi aynı kalır.

- amount günlük miktardır, besinin get_meta'daki biriminde. amount: null hedefi kaldırır (type yine verilir).
- type ${TARGET_TYPE_MEANING}. Kalori, karbonhidrat ve yağ çoğu zaman around, protein ve lif min, sodyum max'tır; kullanıcı başka türlü isterse onun dediği yazılır. Durumların anlamı: ${STATUS_MEANING}.
- valid_from hedefin başladığı gündür, çoğu zaman bugün. Önceki günler eski hedefiyle kalır; geçmiş bir tarih verilirse o günden sonraki özetler de değişir. Aynı besin ve aynı tarih yeniden verilirse o hedef düzeltilir.
- Profilden hesaplanan kalori ve makro önerisi get_profile'dadır; kullanıcı onaylarsa buradan yazılır.

Yanıt: changed yazılanlar, targets bugün geçerli olan hedefler. İleri tarihli hedef targets'ta henüz görünmez.`,
    input: setTargetsInput.shape,
    output: z.object({
      changed: z.array(
        z.object({
          nutrient_key: z.string(),
          amount: z.number().nullable(),
          type: z.enum(TARGET_TYPES),
          valid_from: z.string(),
        }),
      ),
      ...targetList,
    }),
    run: async (input, context) => {
      const { changed, current } = await setTargets(user, context, input);
      return { changed, ...toTargetList(current) };
    },
  });
}
