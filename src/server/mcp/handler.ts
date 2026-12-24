import { requireMcpAuth } from "@better-auth/mcp";
import {
  type AuthInfo,
  createMcpHandler,
  McpServer,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import type { Auth } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import { user } from "../db/auth-schema.ts";
import type { Db } from "../db/client.ts";
import type { UserDb } from "../db/user.ts";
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

export type RegisterTools = (server: McpServer, user: UserDb) => void | Promise<void>;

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

/** Belirteç imzalıdır ve bir süre kendi başına geçerlidir: sahibi o arada silinmiş olabilir. */
async function existingUser(db: Db, sub: unknown): Promise<string | undefined> {
  if (typeof sub !== "string" || sub === "") return undefined;
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.id, sub));
  return row?.id;
}

/** Eklentinin geçersiz belirtece verdiği yanıtın aynısı: istemci yeniden yetki istemesi gerektiğini anlar. */
function unknownUserResponse(config: Config): Response {
  const { origin, pathname } = new URL(config.mcpUrl);
  const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${pathname}", scope="${NUTRITION_SCOPES.join(" ")}", error="invalid_token"`;
  return new Response(null, { status: 401, headers: { "www-authenticate": challenge } });
}

export function createMcpEndpoint(
  auth: Auth,
  config: Config,
  db: Db,
  register: RegisterTools = registerTools,
): (request: Request) => Promise<Response> {
  // `legacy` verilmedi: varsayılan değer 2025 protokolünü kullanan istemcileri de (yine oturumsuz)
  // kabul eder. Better Auth örneğindeki `legacy: "reject"` claude.ai'yi dışarıda bırakabilir.
  const handler = createMcpHandler(async ({ authInfo }) => {
    // Kullanıcı istekle birlikte gelir. Buraya kadar gelmemişse kod hatasıdır; başka bir kullanıcıya düşülmez.
    const userId = authInfo?.extra?.userId;
    if (typeof userId !== "string") throw new Error("MCP isteğinin kullanıcısı yok");
    const server = new McpServer({ name: "beslenme", version: "0.1.0" }, { instructions: INSTRUCTIONS });
    await register(server, { db, userId });
    return server;
  });

  const protectedHandler = requireMcpAuth(
    auth,
    async (request, claims) => {
      const userId = await existingUser(db, claims.sub);
      if (userId === undefined) return unknownUserResponse(config);
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const authInfo: AuthInfo = {
        token: request.headers.get("authorization")?.replace(/^\S+\s+/, "") ?? "",
        clientId,
        scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
        expiresAt: claims.exp,
        resource: new URL(config.mcpUrl),
        extra: { userId },
      };
      await logCall(request, clientId);
      return handler.fetch(request, { authInfo });
    },
    { resource: config.mcpUrl, challengeScopes: [...NUTRITION_SCOPES] },
  );

  // MCP belirtimi tarayıcıdan gelen isteklerde Origin denetimini zorunlu tutar.
  // Origin göndermeyen istemciler (sunucular, komut satırı araçları) etkilenmez.
  const allowedOrigins = [new URL(config.appUrl).hostname, "claude.ai", "claude.com"];
  return async (request) => originValidationResponse(request, allowedOrigins) ?? protectedHandler(request);
}
