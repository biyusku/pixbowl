import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import { getMeta } from "../services/meta.ts";
import { addTool } from "./tool.ts";

export function registerTools(server: McpServer) {
  addTool(server, "get_meta", {
    scope: "nutrition:read",
    title: "Sistem bilgisi",
    description:
      "Saat dilimini, günün başladığı saati, sunucuya göre bugünün tarihini ve şema sürümünü verir. " +
      "Tarih içeren bir işlemden önce çağır: gece yarısı ile gün sınırı arasındaki saatler önceki güne aittir.",
    input: z.object({}),
    output: z.object({
      timeZone: z.string().describe("IANA saat dilimi"),
      dayStart: z.string().describe("Günün başladığı yerel saat, SS:DD"),
      today: z.string().describe("Gün sınırına göre bugünün tarihi, YYYY-AA-GG"),
      schemaVersion: z.number().int().describe("Araçların döndürdüğü veri biçiminin sürümü"),
    }),
    run: () => getMeta(new Date()),
  });
}
