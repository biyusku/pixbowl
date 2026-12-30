import { Client, StreamableHTTPClientTransport, UnauthorizedError } from "@modelcontextprotocol/client";
import type { Page } from "playwright";
import { expect } from "vitest";
import { ClaudeLikeProvider } from "../claude-client.ts";
import { CHATGPT_CLIENT, CLAUDE_CLIENT } from "../helpers.ts";

/** Bağlanmak isteyen: belgesinin adresi (sunucu gerçeğini indirir) ve kodun döneceği yer. */
export type Asker = { clientId: string; redirectUrl: string };
export const CLAUDE: Asker = { clientId: CLAUDE_CLIENT.client_id, redirectUrl: "https://claude.ai/api/mcp/auth_callback" };
export const CHATGPT: Asker = { clientId: CHATGPT_CLIENT.client_id, redirectUrl: "https://chatgpt.com/connector_platform_oauth_redirect" };

/** Asistanın bağlanma isteği: tarayıcının (`page`) açacağı adres ve dönüşte alınan kodla kurulan bağlantı. */
export async function askToConnect(page: Page, appUrl: string, { clientId, redirectUrl }: Asker = CLAUDE) {
  const mcpUrl = new URL(`${appUrl}/mcp`);
  const authProvider = new ClaudeLikeProvider(clientId, redirectUrl);
  const transport = new StreamableHTTPClientTransport(mcpUrl, { authProvider });
  const newClient = () => new Client({ name: "deneme", version: "1.0.0" });
  await expect(newClient().connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);
  return {
    address: String(authProvider.authorizationUrl),
    returned: () => page.waitForURL((url) => url.href.startsWith(redirectUrl)),
    async connect() {
      await transport.finishAuth(new URL(page.url()).searchParams);
      const client = newClient();
      await client.connect(new StreamableHTTPClientTransport(mcpUrl, { authProvider }));
      return client;
    },
  };
}

/** Yetki kodu gerçek asistana gitmesin: dönüş adresleri tarayıcıda yakalanır. */
export async function catchReturns(page: Page) {
  for (const { redirectUrl } of [CLAUDE, CHATGPT]) await page.context().route(`${redirectUrl}**`, (route) => route.fulfill({ body: "geri döndü" }));
}

/**
 * Kişi asistanında adresi ekler ve başka bir sekmede izin verir; asistan bağlanıp kullanmaya başlar. `allowed`, izin
 * verildikten sonra asistan daha bağlanmadan çalışır.
 */
export async function connectInTab(page: Page, appUrl: string, { asker = CLAUDE, allowed = async () => {} }: { asker?: Asker; allowed?: () => Promise<void> } = {}) {
  const tab = await page.context().newPage();
  const assistant = await askToConnect(tab, appUrl, asker);
  await tab.goto(assistant.address);
  await tab.getByRole("button", { name: "İzin ver" }).click();
  await assistant.returned();
  await allowed();
  const client = await assistant.connect();
  await tab.close();
  return client;
}
