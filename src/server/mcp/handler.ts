import { requireMcpAuth } from "@better-auth/mcp";
import {
  type AuthInfo,
  createMcpHandler,
  McpServer,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import type { Auth } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { NUTRITION_SCOPES } from "../scopes.ts";
import { registerTools } from "./tools.ts";

/**
 * Araçların birlikte nasıl kullanıldığı. Her istemci bunu modele vermeyebilir: burada yazan ve
 * vazgeçilmez olan her şey araç açıklamalarında da vardır.
 */
export const INSTRUCTIONS = `Kullanıcının kişisel beslenme günlüğü: yenenleri kaydeder, günlük hedeflerle karşılaştırır. Toplam, oran ve öneri hesabını sunucu yapar.

- Yemek kaydı: search_foods, bulunursa food_id ile, bulunmazsa serbest kayıtla log_entries.
- Bugünün tarihi, gün sınırı ve besinlerin birimleri: get_meta.
- Durum soruları: get_summary. Tek tek kayıtlar: list_entries.
- Bilinmeyen değer 0 yazılmaz, boş bırakılır. Olmadığı bilinen değer ise 0 yazılır (sade kahvede protein, takviyede kalori ve makrolar); yoksa günün toplamı eksik görünür. Yanıtlarda null ve no_data "bilinmiyor" demektir.`;

export type RegisterTools = (server: McpServer, db: Db) => void | Promise<void>;

/** Hangi istemcinin hangi protokolle ne çağırdığını yazar. Araç girdileri kişisel veridir, yazılmaz. */
async function logCall(request: Request, clientId: string) {
  const body = (await request
    .clone()
    .json()
    .catch(() => null)) as { method?: string; params?: { name?: string; protocolVersion?: string } } | null;
  console.log(
    JSON.stringify({
      event: "mcp",
      method: body?.method ?? request.method,
      tool: body?.method === "tools/call" ? body.params?.name : undefined,
      protocol: request.headers.get("mcp-protocol-version") ?? body?.params?.protocolVersion,
      client: clientId,
      agent: request.headers.get("user-agent"),
    }),
  );
}

export function createMcpEndpoint(
  auth: Auth,
  config: Config,
  db: Db,
  register: RegisterTools = registerTools,
): (request: Request) => Promise<Response> {
  // `legacy` verilmedi: varsayılan değer 2025 protokolünü kullanan istemcileri de (yine oturumsuz)
  // kabul eder. Better Auth örneğindeki `legacy: "reject"` claude.ai'yi dışarıda bırakabilir.
  const handler = createMcpHandler(async () => {
    const server = new McpServer({ name: "beslenme", version: "0.1.0" }, { instructions: INSTRUCTIONS });
    await register(server, db);
    return server;
  });

  const protectedHandler = requireMcpAuth(
    auth,
    async (request, claims) => {
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const authInfo: AuthInfo = {
        token: request.headers.get("authorization")?.replace(/^\S+\s+/, "") ?? "",
        clientId,
        scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
        expiresAt: claims.exp,
        resource: new URL(config.mcpUrl),
      };
      await logCall(request, clientId);
      return handler.fetch(request, { authInfo });
    },
    { resource: config.mcpUrl, challengeScopes: [...NUTRITION_SCOPES] },
  );

  // MCP belirtimi tarayıcıdan gelen isteklerde Origin denetimini zorunlu tutar.
  // Origin göndermeyen istemciler (sunucular, komut satırı araçları) etkilenmez.
  const allowedOrigins = [config.rpId, "claude.ai", "claude.com"];
  return async (request) => originValidationResponse(request, allowedOrigins) ?? protectedHandler(request);
}
