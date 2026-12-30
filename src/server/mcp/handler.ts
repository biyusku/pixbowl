import { requireMcpAuth } from "@better-auth/mcp";
import {
  type AuthInfo,
  type CallToolResult,
  createMcpHandler,
  McpServer,
  type McpServerFactory,
  originValidationResponse,
} from "@modelcontextprotocol/server";
import { ASSISTANTS, assistantOf } from "../assistants.ts";
import type { Auth } from "../auth/auth.ts";
import { useConnection } from "../auth/connections.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import type { UserDb } from "../db/user.ts";
import { createLimiter, LIMITS, waitMessage } from "../http/limits.ts";
import { PAGE } from "../http/pages.ts";
import { NUTRITION_SCOPES } from "../scopes.ts";
import { consentState } from "../services/consents.ts";
import { createListChanges } from "./list-changes.ts";
import { registerTools } from "./tools.ts";

/**
 * Araçların birlikte nasıl kullanıldığı. Her istemci bunu modele vermeyebilir: burada yazan ve
 * vazgeçilmez olan her şey araç açıklamalarında da vardır.
 */
export const INSTRUCTIONS = `Kullanıcının kişisel beslenme günlüğü: yenenleri kaydeder, günlük hedeflerle karşılaştırır. Toplam, oran ve öneri hesabını sunucu yapar.

- Yemek kaydı: search_foods, bulunursa food_id ile, bulunmazsa serbest kayıtla log_entries.
- İçme suyu yemek kaydı değildir, log_water ile yazılır.
- Tarih, gün sınırı ve birimler: get_meta. Durum soruları: get_summary. Tek tek kayıtlar: list_entries.
- Bilinmeyen besin yazılmaz. Olmadığı bilinen değer ise 0 yazılır. Yanıtlarda null ve no_data "bilinmiyor" demektir.`;

export type RegisterTools = (server: McpServer, user: UserDb) => void | Promise<void>;

type Message = { id?: string | number; method?: string; params?: { name?: string; protocolVersion?: string } };

/** İstekteki çağrılar. Protokolün eski sürümleri tek istekte bir liste dolusu çağrı kabul eder; her biri ayrı iştir. */
async function readMessages(request: Request): Promise<Message[]> {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => null);
  // Biçimi SDK denetler; burada bozuk bir gövde yalnızca boş bir çağrı gibi sayılır.
  return (Array.isArray(body) ? body : [body]).map((message) => (message ?? {}) as Message);
}

/** Hangi istemcinin hangi protokolle ne çağırdığını yazar. Araç girdileri kişisel veridir, yazılmaz. */
function logCalls(request: Request, messages: Message[], clientId: string) {
  for (const { method, params } of messages) {
    console.log(
      JSON.stringify({
        event: "mcp",
        method: method ?? request.method,
        tool: method === "tools/call" ? params?.name : undefined,
        protocol: request.headers.get("mcp-protocol-version") ?? params?.protocolVersion,
        client: clientId,
        agent: request.headers.get("user-agent"),
      }),
    );
  }
}

/** Asistan iletiyi okuyabilsin diye protokolün hata biçimiyle. */
function tooManyCallsResponse(messages: Message[], wait: number): Response {
  const message = `${waitMessage(wait)} Yazma aracında aynı client_request_id kullanılırsa iki kez yazılmaz.`;
  const id = messages.length === 1 ? (messages[0]?.id ?? null) : null;
  return Response.json(
    { jsonrpc: "2.0", id, error: { code: -32000, message } },
    { status: 429, headers: { "retry-after": String(wait) } },
  );
}

/** Eklentinin geçersiz belirtece verdiği yanıtın aynısı: istemci yeniden yetki istemesi gerektiğini anlar. */
function refusedTokenResponse(config: Config): Response {
  const { origin, pathname } = new URL(config.mcpUrl);
  const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${pathname}", scope="${NUTRITION_SCOPES.join(" ")}", error="invalid_token"`;
  return new Response(null, { status: 401, headers: { "www-authenticate": challenge } });
}

/**
 * Rızası olmayan hesapta araçlar listelenir ama hiçbirinin kodu çalışmaz: her çağrı kişiye ne yapacağını söyler. Protokol
 * hatası modele ulaşmayabilir, araç hatası ulaşır. Aracın nasıl eklendiğinden bağımsızdır, yeni araç kendiliğinden kapalıdır.
 */
function refuseTools(server: McpServer, appUrl: string) {
  const message =
    "Bu hesapta kayıt tutabilmek için kişinin önce siteye girip verisinin işlenmesine izin vermesi gerekiyor. " +
    `Ona şu adresi açmasını söyle: ${appUrl}${PAGE.today} İzin verince aynı isteği yeniden dene; yeniden bağlanmak gerekmez.`;
  const refusal: CallToolResult = {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { code: "consent_required", message },
  };
  const add = server.registerTool.bind(server) as (name: string, config: object, run: () => CallToolResult) => never;
  server.registerTool = ((name: string, config: object) => add(name, config, () => refusal)) as typeof server.registerTool;
}

export function createMcpEndpoint(
  auth: Auth,
  config: Config,
  db: Db,
  register: RegisterTools = registerTools,
): (request: Request) => Promise<Response> {
  const limit = createLimiter(LIMITS.mcp);
  // `legacy` verilmedi: varsayılan değer 2025 protokolünü kullanan istemcileri de (yine oturumsuz)
  // kabul eder. Better Auth örneğindeki `legacy: "reject"` claude.ai'yi dışarıda bırakabilir.
  const buildServer: McpServerFactory = async ({ authInfo }) => {
    // Kullanıcı istekle birlikte gelir. Buraya kadar gelmemişse kod hatasıdır; başka bir kullanıcıya düşülmez.
    const userId = authInfo?.extra?.userId;
    if (typeof userId !== "string") throw new Error("MCP isteğinin kullanıcısı yok");
    const server = new McpServer({ name: "pixbowl", title: "Pixbowl", version: "0.1.0" }, { instructions: INSTRUCTIONS });
    if ((await consentState({ db, userId })) !== "given") refuseTools(server, config.appUrl);
    await register(server, { db, userId });
    return server;
  };
  const handler = createMcpHandler(buildServer, { bus: createListChanges() });

  const protectedHandler = requireMcpAuth(
    auth,
    async (request, claims) => {
      // Belirteç imzalıdır ve bir süre kendi başına geçerlidir: sahibi o arada silinmiş, bağlantısı kesilmiş olabilir.
      const userId = String(claims.sub ?? "");
      const clientId = String(claims.azp ?? claims.client_id ?? "");
      const assistant = assistantOf(clientId);
      if (!assistant || !(await useConnection(db, { userId, clientId, issuedAt: Number(claims.iat) }))) return refusedTokenResponse(config);
      const messages = await readMessages(request);
      const wait = limit(userId, Math.max(1, messages.length));
      if (wait > 0) return tooManyCallsResponse(messages, wait);
      const authInfo: AuthInfo = {
        token: request.headers.get("authorization")?.replace(/^\S+\s+/, "") ?? "",
        clientId,
        scopes: typeof claims.scope === "string" ? claims.scope.split(" ") : [],
        expiresAt: claims.exp,
        resource: new URL(config.mcpUrl),
        extra: { userId, actor: assistant.key },
      };
      logCalls(request, messages, clientId);
      return handler.fetch(request, { authInfo });
    },
    { resource: config.mcpUrl, challengeScopes: [...NUTRITION_SCOPES] },
  );

  // MCP belirtimi tarayıcıdan gelen isteklerde Origin denetimini zorunlu tutar.
  // Origin göndermeyen istemciler (sunucular, komut satırı araçları) etkilenmez.
  const allowedOrigins = [new URL(config.appUrl).hostname, ...ASSISTANTS.flatMap(({ hosts }) => hosts)];
  return async (request) => originValidationResponse(request, allowedOrigins) ?? protectedHandler(request);
}
