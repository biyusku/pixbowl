import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { OWNER_ID } from "../../src/server/auth/auth.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import type { RegisterTools } from "../../src/server/mcp/handler.ts";
import { MCP_URL, obtainTokens, startApp, type TestApp } from "../helpers.ts";

type ToolResult = { isError: boolean; text: string; data: any };

/** Gerçek uygulamaya, OAuth akışından alınmış belirteçle bağlanan resmî MCP istemcisi. */
export async function connect(app: TestApp, options?: { scope?: string; userId?: string }) {
  const { access_token } = await obtainTokens(app, options);
  const client = new Client({ name: "test", version: "1.0.0" }, { versionNegotiation: { mode: "auto" } });
  const headers = { authorization: `Bearer ${access_token}` };
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { fetch: app.fetch, requestInit: { headers } }));
  const call = async (name: string, args: object = {}): Promise<ToolResult> => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    const [block] = result.content as { type: string; text: string }[];
    return { isError: result.isError === true, text: block?.text ?? "", data: result.structuredContent };
  };
  return { client, call };
}

let requests = 0;
/** Yeni bir yazma için yeni bir kimlik. */
export const newId = () => ({ client_request_id: `istek-${++requests}` });

/** Uygulama ve bağlı istemci; `registerTools` verilirse gerçek araçların yerine onlar eklenir. */
export async function startTools(registerTools?: RegisterTools) {
  const app = await startApp({ registerTools });
  const tools = await connect(app);
  return { app, me: { db: app.db, userId: OWNER_ID } satisfies UserDb, ...tools };
}
