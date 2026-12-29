import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { createListChanges } from "../src/server/mcp/list-changes.ts";
import { MCP_URL, obtainTokens, startApp, type TestApp } from "./helpers.ts";

// Araç listesi eskiyince (docs/parca-6c.md, 4. bölüm): akış açan istemci listeyi yeniden okuması gerektiğini duyar.

let app: TestApp;
let token: string;
const open: AbortController[] = [];

beforeAll(async () => {
  app = await startApp();
  token = (await obtainTokens(app)).access_token;
});
afterEach(() => open.splice(0).forEach((controller) => controller.abort()));

const headers = () => ({ authorization: `Bearer ${token}` });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ham akış: sunucunun o ana kadar yazdığı iletiler, geliş sırasıyla. */
async function listen(notifications: object) {
  const controller = new AbortController();
  open.push(controller);
  const meta = { protocolVersion: "2026-07-28", clientInfo: { name: "test", version: "1" }, clientCapabilities: {} };
  const response = await app.fetch(MCP_URL, {
    method: "POST",
    signal: controller.signal,
    headers: {
      ...headers(),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "subscriptions/listen",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "subscriptions/listen",
      params: { _meta: Object.fromEntries(Object.entries(meta).map(([key, value]) => [`io.modelcontextprotocol/${key}`, value])), notifications },
    }),
  });
  expect(response.status).toBe(200);
  let text = "";
  void response.body!.pipeThrough(new TextDecoderStream()).pipeTo(new WritableStream({ write: (chunk) => void (text += chunk) })).catch(() => {});
  return async () => {
    await wait(200);
    return [...text.matchAll(/^data: (.+)$/gm)].map(([, data]) => (JSON.parse(data!) as { method?: string }).method);
  };
}

test("akış açılınca önce onay, ardından bir kez 'araç listesi değişti' gelir; her yeni akışta yeniden", async () => {
  const expected = ["notifications/subscriptions/acknowledged", "notifications/tools/list_changed"];
  const first = await listen({ toolsListChanged: true });
  expect(await first()).toEqual(expected);
  const second = await listen({ toolsListChanged: true });
  expect(await second()).toEqual(expected);
  // Yeni açılan akış, açık duranlara bir şey göndermez.
  expect(await first()).toEqual(expected);
});

test("istemediği bildirim gönderilmez", async () => {
  const messages = await listen({ promptsListChanged: true });
  // Sunucunun hiç göndermeyeceği bir bildirimi isteyen akış onaydan sonra kapanır; ikinci ileti kapanışın boş yanıtıdır.
  expect(await messages()).toEqual(["notifications/subscriptions/acknowledged", undefined]);
});

test("kurulurken kapanan akışa yazılmaz; araya giren gerçek değişiklik yine herkese gider", async () => {
  const bus = createListChanges();
  const heard: string[] = [];
  bus.subscribe(() => heard.push("kapanan"))();
  bus.subscribe(({ kind }) => heard.push(kind));
  await wait(0);
  expect(heard).toEqual(["tools_list_changed"]);
  bus.publish({ kind: "tools_list_changed" });
  expect(heard).toEqual(["tools_list_changed", "tools_list_changed"]);
});

test("resmî istemci bildirimi alınca listeyi kendisi yeniden okur; liste taze sayılacak kadar saklanmaz", async () => {
  const asked: string[] = [];
  const results: { ttlMs?: number; cacheScope?: string }[] = [];
  const counted: typeof fetch = async (input, init) => {
    const { method } = init?.body ? (JSON.parse(init.body as string) as { method: string }) : { method: "" };
    asked.push(method);
    const response = await app.fetch(input as string, init);
    if (method === "tools/list") results.push(((await response.clone().json()) as { result: object }).result);
    return response;
  };
  const refreshed: string[][] = [];
  const client = new Client(
    { name: "test", version: "1.0.0" },
    {
      versionNegotiation: { mode: "auto" },
      listChanged: { tools: { onChanged: (_error, tools) => void refreshed.push((tools ?? []).map(({ name }) => name)) } },
    },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL), { fetch: counted, requestInit: { headers: headers() } }));
  expect(client.getServerCapabilities()).toEqual({ tools: { listChanged: true } });
  await vi.waitFor(() => expect(refreshed).toHaveLength(1));
  expect(refreshed[0]).toContain("log_water");
  expect(asked.filter((method) => method === "tools/list")).toHaveLength(1);
  expect(results[0]!.ttlMs).toBeLessThanOrEqual(5 * 60_000);
  expect(results[0]!.cacheScope).toBe("private");
  await client.close();
});
