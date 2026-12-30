/** Asistan listesi tek başına: kütüphanenin kendi adres denetimi olmasa da yabancı adres tanınmaz. */
import type { McpServer } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import * as z from "zod";
import { assistantOf, connectionName } from "../src/server/assistants.ts";
import { addTool } from "../src/server/mcp/tool.ts";
import { CHATGPT_CLIENT, CLAUDE_CLIENT, CLAUDE_CODE_CLIENT } from "./helpers.ts";

test("asistanlar belgelerinin adresinden tanınır", () => {
  for (const { client_id } of [CLAUDE_CLIENT, CLAUDE_CODE_CLIENT]) expect(assistantOf(client_id)?.key).toBe("claude");
  for (const clientId of [CHATGPT_CLIENT.client_id, "https://chatgpt.com/oauth/baglanti_01-Ab/client.json"]) expect(assistantOf(clientId)?.key).toBe("chatgpt");
});

test.each([
  "",
  "chatgpt",
  "http://chatgpt.com/oauth/client.json",
  "http://claude.ai/oauth/mcp-oauth-client-metadata",
  "https://chatgptxcom/oauth/client.json",
  "https://claudexai/istemci.json",
  "https://kotu.example/https://chatgpt.com/oauth/client.json",
  "https://kotu.example/https://claude.ai/istemci.json",
  "https://claude.ai",
  "https://claude.ai.kotu.example/istemci.json",
  "https://claude.ai/bos luk",
  "https://chatgpt.com/oauth/clientxjson",
  "https://chatgpt.com/oauth/client.json\n",
  "https://chatgpt.com/oauth//client.json",
])("tanınmaz: %j", (clientId) => {
  expect(assistantOf(clientId)).toBeUndefined();
});

test("asistan kendini ötekinin adıyla tanıtsa da kendi adıyla anılır", () => {
  expect(connectionName(CHATGPT_CLIENT.client_id, "Claude")).toBe("ChatGPT");
  expect(connectionName(CLAUDE_CLIENT.client_id, "ChatGPT")).toBe("Claude");
  expect(connectionName(CLAUDE_CODE_CLIENT.client_id, "Claude Code")).toBe("Claude Code");
  expect(connectionName(CHATGPT_CLIENT.client_id, null)).toBe("ChatGPT");
  expect(connectionName("kimliksiz", "Claude")).toBe("Bilinmeyen uygulama");
});

test.each([undefined, {}, { actor: "manual" }, { actor: "baska" }])("asistanı bilinmeyen çağrı aracı çalıştırmaz: %j", async (extra) => {
  const registerTool = vi.fn();
  const run = vi.fn(() => ({ ok: true }));
  addTool({ registerTool } as unknown as McpServer, "yaz", { scope: "nutrition:write", destructive: false, title: "", description: "", input: {}, output: z.object({ ok: z.boolean() }), run });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await registerTool.mock.calls[0]?.[2]({ client_request_id: "k1" }, { http: { authInfo: extra && { extra } } });
  expect(result.isError).toBe(true);
  expect(run).not.toHaveBeenCalled();
  error.mockRestore();
});
