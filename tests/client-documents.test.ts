/** Belgenin kütüphaneye verilmeden önceki tek düzeltmesi: `none`'ı destekleyen istemci `none` ile tanınır. */
import { expect, test, vi } from "vitest";
import { acceptingPublicClients } from "../src/server/auth/client-documents.ts";
import { CHATGPT_CLIENT, CLAUDE_CLIENT } from "./helpers.ts";

const URL_OF_CHATGPT = CHATGPT_CLIENT.client_id;
const fetching = (response: Response, url = URL_OF_CHATGPT) => acceptingPublicClients(async () => response)(url, {});
const body = async (document: unknown, url?: string) => (await fetching(Response.json(document), url)).json();

test("ChatGPT'nin belgesinde yalnızca yöntem alanı değişir", async () => {
  expect(await body(CHATGPT_CLIENT)).toEqual({ ...CHATGPT_CLIENT, token_endpoint_auth_method: "none" });
});

test.each([
  ["none desteklemeyen", { ...CHATGPT_CLIENT, token_endpoint_auth_methods_supported: ["private_key_jwt"] }],
  ["listesi olmayan", { ...CHATGPT_CLIENT, token_endpoint_auth_methods_supported: undefined }],
  ["listesi dizi olmayan", { ...CHATGPT_CLIENT, token_endpoint_auth_methods_supported: "none" }],
  ["zaten none olan", CLAUDE_CLIENT],
  ["nesne olmayan", null],
])("%s belge olduğu gibi kalır", async (_, document) => {
  const text = JSON.stringify(document, null, 2);
  expect(await (await fetching(new Response(text))).text()).toBe(text);
});

test("listede olmayan adresin belgesine dokunulmaz", async () => {
  const response = Response.json(CHATGPT_CLIENT);
  expect(await fetching(response, "https://kotu.example/oauth/client.json")).toBe(response);
});

test("önbellek başlıkları kalır; isteğin seçenekleri indiriciye aynen gider", async () => {
  const headers = { "cache-control": "max-age=3600", etag: '"s1"', "last-modified": "Tue, 29 Dec 2026 10:00:00 GMT", vary: "accept", age: "5", "content-type": "application/json" };
  const fetchDocument = vi.fn(async () => new Response(JSON.stringify(CHATGPT_CLIENT), { headers }));
  const init = { headers: new Headers({ "if-none-match": '"s0"' }), redirect: "manual" as const, signal: new AbortController().signal };
  const response = await acceptingPublicClients(fetchDocument)(URL_OF_CHATGPT, init);
  expect(Object.fromEntries(response.headers)).toEqual(headers);
  expect(fetchDocument.mock.calls).toEqual([[URL_OF_CHATGPT, init]]);
});

test.each([304, 302, 404, 500])("%s yanıtı olduğu gibi geçer", async (status) => {
  const response = new Response(null, { status });
  expect(await fetching(response)).toBe(response);
});

test.each([404, 500])("belge taşıyan %s yanıtı başarılıya çevrilmez", async (status) => {
  const response = Response.json(CHATGPT_CLIENT, { status });
  expect(await fetching(response)).toBe(response);
});

test("izlenmiş bir yönlendirme kütüphaneden saklanmaz", async () => {
  const response = Response.json(CHATGPT_CLIENT);
  Object.defineProperty(response, "redirected", { value: true });
  expect((await fetching(response)).redirected).toBe(true);
});

test("sınırdan büyük gövde biriktirilmez: sınırı aşınca olduğu gibi akar, okuyan bırakınca kaynağı da kapanır", async () => {
  let sent = 0;
  const cancelled = vi.fn();
  const long = new ReadableStream<Uint8Array>({
    pull: (out) => {
      // Biriktiren bir kod testi belleği doldurarak değil, aşağıdaki sayıda düşürsün.
      if (sent >= 64 * 1024) return out.close();
      sent += 1024;
      out.enqueue(new Uint8Array(1024).fill(32));
    },
    cancel: cancelled,
  });
  const reader = (await fetching(new Response(long))).body!.getReader();
  let read = 0;
  while (read <= 5 * 1024) read += (await reader.read()).value!.byteLength;
  expect(sent).toBeLessThan(16 * 1024);
  await reader.cancel();
  await vi.waitFor(() => expect(cancelled).toHaveBeenCalled());
});

test("yarıda kesilen indirmenin hatası kütüphaneye ulaşır", async () => {
  const failure = Object.assign(new Error("koptu"), { code: "ECONNRESET" });
  const broken = new ReadableStream<Uint8Array>({
    start: (out) => out.enqueue(new Uint8Array(10)),
    pull: (out) => out.error(failure),
  });
  await expect((await fetching(new Response(broken))).text()).rejects.toBe(failure);
});
