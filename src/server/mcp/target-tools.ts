import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Db } from "../db/client.ts";
import { TARGET_TYPES } from "../db/nutrition-schema.ts";
import { getTargets, getTargetsInput, type TargetList } from "../services/targets.ts";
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

export function registerTargetTools(server: McpServer, db: Db) {
  addTool(server, "get_targets", {
    scope: "nutrition:read",
    title: "Günlük hedefler",
    description:
      "Verilen günde geçerli günlük hedefleri verir. type min ulaşılacak, max aşılmayacak miktardır; " +
      "valid_from hedefin başladığı gündür. without_target hedefi olmayan besinlerdir. " +
      "Yenenlerin hedefe oranı için get_summary kullanılır.",
    input: getTargetsInput.shape,
    output: z.object(targetList),
    run: (input) => toTargetList(getTargets(db, input)),
  });
}
