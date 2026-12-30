import { type AuthInfo, type CallToolResult, type McpServer, requireScopes, type ServerContext } from "@modelcontextprotocol/server";
import type * as z from "zod";
import { type AssistantKey, isAssistantKey } from "../assistants.ts";
import type { NutritionScope } from "../scopes.ts";
import { ServiceError } from "../services/errors.ts";
import { parseInput, strictObject } from "../services/input.ts";
import { clientRequestId, type WriteContext } from "../services/write.ts";
import { unexpectedError } from "../unexpected-error.ts";
import { announced } from "./announce.ts";

type Args<Shape extends z.ZodRawShape> = z.output<z.ZodObject<Shape, z.core.$strict>>;

type Tool<Shape extends z.ZodRawShape, Output extends z.ZodObject> = Access & {
  title: string;
  description: string;
  /** Alanlar servis şemasından gelir (`createEntriesInput.shape`), burada yeniden yazılmaz. */
  input: Shape;
  output: Output;
  /** `context` yazan servis fonksiyonuna olduğu gibi verilir; okuma aracının işine yaramaz. */
  run: (args: Args<Shape>, context: WriteContext) => z.input<Output> | Promise<z.input<Output>>;
};

/** Aracın istediği kapsam. Zorunludur: kapsamını bildirmeyen araç derlenmez. */
type Access =
  | { scope: Extract<NutritionScope, "nutrition:read"> }
  | {
      scope: Extract<NutritionScope, "nutrition:write">;
      /** Var olan bir değeri silebilir ya da üzerine yazabilir mi; yalnızca ekliyorsa false. */
      destructive: boolean;
    };

const writeInput = {
  client_request_id: clientRequestId.describe(
    "Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı",
  ),
};

/** Bir hata yanıtında en çok bu kadar sorun yazılır; hepsi aynı yanlışın tekrarıysa yanıt şişmesin. */
const MAX_PROBLEMS = 20;

const clip = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text);

/** Sorun ve uyarıda gelen değer ile alan adı istemciden gelir, boyları sınırsızdır. */
export function shorten<T extends { field: string; received: unknown; message: string }>(item: T): T {
  const text = JSON.stringify(item.received) ?? "null";
  return {
    ...item,
    field: clip(item.field, 200),
    received: text.length > 200 ? clip(text, 200) : item.received,
    message: clip(item.message, 800),
  };
}

/** Asistanın okuyup düzeltebileceği araç hatası. Protokol hatası modele ulaşmayabilir, bu ulaşır. */
function serviceErrorResult({ code, problems }: ServiceError): CallToolResult {
  const shown = problems.slice(0, MAX_PROBLEMS).map(shorten);
  const rest = problems.length - shown.length;
  const lines = [...shown.map((problem) => problem.message), ...(rest > 0 ? [`ve ${rest} sorun daha`] : [])];
  return {
    isError: true,
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: { code, problems: shown, omitted_problems: rest },
  };
}

function unexpectedErrorResult(tool: string, error: unknown): CallToolResult {
  const { code, message } = unexpectedError("tool_error", { tool }, error);
  const text =
    `${message} İstek aynı haliyle yeniden denenebilir; ` +
    "yazma aracında aynı client_request_id kullanılırsa iki kez yazılmaz.";
  return { isError: true, content: [{ type: "text", text }], structuredContent: { code, message: text } };
}

/** Çağrıyı yapan asistan. İstekle gelmemişse kod hatasıdır; başka birinin adıyla yazılmaz. */
function actorOf(authInfo: AuthInfo | undefined): AssistantKey {
  const actor = authInfo?.extra?.actor;
  if (!isAssistantKey(actor)) throw new Error("MCP isteğinin asistanı yok");
  return actor;
}

/**
 * Bütün araçlar buradan eklenir; kapsam denetiminin yapıldığı tek yer burasıdır.
 * Kapsam eksikse SDK aracı hiç çalıştırmadan 403 `insufficient_scope` döner.
 *
 * Yazan araçta `client_request_id` zorunludur ve servise bağlamla gider. İşlemi yapan, belirtecin istemcisinin
 * asistanıdır (handler.ts); girdiden de istemcinin beyan ettiği addan da alınmaz.
 */
export function addTool<Shape extends z.ZodRawShape, Output extends z.ZodObject>(
  server: McpServer,
  name: string,
  tool: Tool<Shape, Output>,
) {
  const writes = tool.scope === "nutrition:write";
  const input = strictObject({ ...(writes && writeInput), ...tool.input });
  server.registerTool(
    name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: announced(input),
      outputSchema: tool.output,
      annotations: {
        openWorldHint: false,
        // Aynı client_request_id ile gelen ikinci çağrı bir şey değiştirmediği için yazan araç da yinelenebilir.
        ...(writes ? { readOnlyHint: false, destructiveHint: tool.destructive, idempotentHint: true } : { readOnlyHint: true }),
      },
      scopeChallenge: requireScopes(tool.scope),
    },
    async (args: unknown, { http }: ServerContext): Promise<CallToolResult> => {
      try {
        const actor = actorOf(http?.authInfo);
        // Çıktı da burada denetlenir: uymazsa SDK'nın ayrıntılı iletisi yerine genel ileti dönsün.
        const { client_request_id, ...own } = parseInput(input, args ?? {}) as Args<typeof writeInput>;
        const result = tool.output.parse(await tool.run(own as Args<Shape>, { actor, client_request_id }));
        return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        if (error instanceof ServiceError) return serviceErrorResult(error);
        return unexpectedErrorResult(name, error);
      }
    },
  );
}
