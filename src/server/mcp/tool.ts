import { type CallToolResult, type McpServer, requireScopes } from "@modelcontextprotocol/server";
import type * as z from "zod";
import type { NutritionScope } from "../scopes.ts";
import { ServiceError } from "../services/errors.ts";
import { parseInput, strictObject } from "../services/input.ts";
import { clientRequestId, type WriteContext } from "../services/write.ts";
import { announced } from "./announce.ts";

type Args<Shape extends z.ZodRawShape> = z.output<z.ZodObject<Shape, z.core.$strict>>;

type Tool<Shape extends z.ZodRawShape, Output extends z.ZodObject> = Access & {
  title: string;
  description: string;
  /** Alanlar servis şemasından gelir (`createEntriesInput.shape`), burada yeniden yazılmaz. */
  input: Shape;
  output: Output;
  /** `context` yazan servis fonksiyonuna olduğu gibi verilir; okuma aracının işine yaramaz. */
  run: (args: Args<Shape>, context: WriteContext) => z.input<Output>;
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
    "Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı",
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

/** Claude'un okuyup düzeltebileceği araç hatası. Protokol hatası modele ulaşmayabilir, bu ulaşır. */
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

/**
 * Beklenmeyen istisna. İletisi SQL, dosya yolu ya da girilen veriyi taşıyabilir: istemciye hiç gitmez,
 * günlüğe de yalnızca türü ve kodun neresinde olduğu yazılır.
 */
function unexpectedErrorResult(tool: string, error: unknown): CallToolResult {
  let cause = error;
  while (cause instanceof Error && cause.cause !== undefined) cause = cause.cause;
  const { name, code, stack }: Error & { code?: unknown } = cause instanceof Error ? cause : new Error();
  const at = stack?.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 8).map((line) => line.trim());
  console.error(JSON.stringify({ event: "tool_error", tool, error: name, code, at }));
  const message =
    "Sunucuda beklenmeyen bir hata oluştu. İstek aynı haliyle yeniden denenebilir; " +
    "yazma aracında aynı client_request_id kullanılırsa iki kez yazılmaz.";
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { code: "internal_error", message },
  };
}

/**
 * Bütün araçlar buradan eklenir; kapsam denetiminin yapıldığı tek yer burasıdır.
 * Kapsam eksikse SDK aracı hiç çalıştırmadan 403 `insufficient_scope` döner.
 *
 * Yazan araçta `client_request_id` zorunludur ve servise bağlamla gider. İşlemi yapan her zaman
 * `claude`'dur, girdiden alınmaz.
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
    (args: unknown): CallToolResult => {
      try {
        // Çıktı da burada denetlenir: uymazsa SDK'nın ayrıntılı iletisi yerine genel ileti dönsün.
        const { client_request_id, ...own } = parseInput(input, args ?? {}) as Args<typeof writeInput>;
        const result = tool.output.parse(tool.run(own as Args<Shape>, { actor: "claude", client_request_id }));
        return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        if (error instanceof ServiceError) return serviceErrorResult(error);
        return unexpectedErrorResult(name, error);
      }
    },
  );
}
