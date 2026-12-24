import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import type { Page } from "playwright";
import { expect } from "vitest";
import { ClaudeLikeProvider } from "../claude-client.ts";
import { CLAUDE_CLIENT } from "../helpers.ts";

export const CLAUDE_RETURN = "https://claude.ai/api/mcp/auth_callback";

/** Claude'un bağlanma isteği: tarayıcının (`page`) açacağı adres ve dönüşte alınan kodla kurulan bağlantı. */
export async function askAsClaude(page: Page, appUrl: string, clientId: string = CLAUDE_CLIENT.client_id, redirectUrl = CLAUDE_RETURN) {
  const mcpUrl = new URL(`${appUrl}/mcp`);
  const authProvider = new ClaudeLikeProvider(clientId, redirectUrl);
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider });
  await expect(new Client({ name: "Claude", version: "1.0.0" }).connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);
  return {
    address: String(authProvider.authorizationUrl),
    returned: () => page.waitForURL((url) => url.href.startsWith(redirectUrl)),
    async connect() {
      await transport.finishAuth(new URL(page.url()).searchParams);
      const client = new Client({ name: "Claude", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider }));
      return client;
    },
  };
}
