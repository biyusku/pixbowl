import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { NUTRIENT_GROUPS } from "../db/nutrition-schema.ts";
import { getMeta } from "../services/meta.ts";
import { registerEntryTools } from "./entry-tools.ts";
import { registerFoodTools } from "./food-tools.ts";
import { registerProfileTools } from "./profile-tools.ts";
import { registerSummaryTools } from "./summary-tools.ts";
import { registerTargetTools } from "./target-tools.ts";
import { addTool } from "./tool.ts";
import { registerWaterTools } from "./water-tools.ts";

export async function registerTools(server: McpServer, user: UserDb) {
  addTool(server, "get_meta", {
    scope: "nutrition:read",
    title: "Sistem bilgisi",
    description:
      "Saat dilimini, gün başlangıcını, bugünün tarihini ve takip edilen besinleri birimleriyle verir. " +
      "Miktarlar her yerde bu anahtar ve birimle yazılır. Tarih içeren bir işlemden önce çağrılır: " +
      "gece yarısı ile gün başlangıcı arasındaki saatler önceki güne aittir.",
    input: {},
    output: z.object({
      time_zone: z.string().describe("IANA saat dilimi"),
      day_start: z.string().describe("Günün başladığı yerel saat, SS:DD"),
      today: z.string().describe("Gün sınırına göre bugünün tarihi, YYYY-AA-GG"),
      nutrients: z.array(
        z.object({
          key: z.string().describe("Besinin anahtarı"),
          name: z.string().describe("Türkçe adı"),
          unit: z.string().describe("Besinin tek birimi"),
          group: z.enum(NUTRIENT_GROUPS),
          decimals: z.number().int().describe("Toplamların ondalık sayısı; kullanıcıya da böyle söylenir"),
        }),
      ),
      schema_version: z.number().int().describe("Araçların döndürdüğü veri biçiminin sürümü"),
    }),
    run: () => getMeta(user, new Date()),
  });
  registerFoodTools(server, user);
  await registerEntryTools(server, user);
  registerWaterTools(server, user);
  registerSummaryTools(server, user);
  registerTargetTools(server, user);
  registerProfileTools(server, user);
}
