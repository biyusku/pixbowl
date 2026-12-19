import { type McpServer, requireScopes } from "@modelcontextprotocol/server";
import type * as z from "zod";
import type { NutritionScope } from "../scopes.ts";

type Tool<Input extends z.ZodObject, Output extends z.ZodObject> = {
  /** Aracın istediği kapsam. Zorunludur: kapsamını bildirmeyen araç derlenmez. */
  scope: NutritionScope;
  title: string;
  description: string;
  input: Input;
  output: Output;
  run: (args: z.output<Input>) => z.input<Output> | Promise<z.input<Output>>;
};

/**
 * Bütün araçlar buradan eklenir; kapsam denetiminin yapıldığı tek yer burasıdır.
 * Kapsam eksikse SDK aracı hiç çalıştırmadan 403 `insufficient_scope` döner.
 */
export function addTool<Input extends z.ZodObject, Output extends z.ZodObject>(
  server: McpServer,
  name: string,
  tool: Tool<Input, Output>,
) {
  server.registerTool(
    name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input as z.ZodObject,
      outputSchema: tool.output,
      annotations: { readOnlyHint: tool.scope === "nutrition:read", openWorldHint: false },
      scopeChallenge: requireScopes(tool.scope),
    },
    async (args) => {
      // SDK girdiyi `tool.input` ile doğrulayıp verir; genel tip bunu kendi başına çıkaramıyor.
      const result = await tool.run(args as z.output<Input>);
      return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    },
  );
}
