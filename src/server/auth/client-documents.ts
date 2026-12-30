import type { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { assistantOf } from "../assistants.ts";

/**
 * Yetkilendirme adresine giriş yapmadan ulaşılabildiği için, `client_id` olarak verilen her adresi
 * indirmek sunucuyu yabancıların yönlendirdiği bir indiriciye çevirir.
 */
export function isClientDocumentAllowed(clientId: string): boolean {
  if (assistantOf(clientId)) return true;
  // Bir asistan başka adres kullanırsa günlükte görülsün. Yolun tamamını yabancı seçtiği için yazılmaz.
  console.warn(JSON.stringify({ event: "oauth_client_rejected", host: new URL(clientId).host }));
  return false;
}

type Fetch = typeof fetchClientMetadataResource;

/** Kütüphanenin kabul ettiği en büyük belge; daha büyüğüne dokunulmaz, onu kütüphane reddeder. */
const MAX_BYTES = 5 * 1024;

/**
 * ChatGPT'nin belgesi tek yöntem alanında `private_key_jwt` yazar, desteklediklerinin listesinde `none` da vardır. Sunucu
 * yalnızca `none` duyurduğu için ChatGPT onu seçer; kütüphane ise tek alana bakıp imza bekler ve `invalid_client` der.
 * Listesinde `none` olan belge kütüphaneye `none` diye verilir, başka hiçbir alan değişmez.
 */
export const acceptingPublicClients =
  (fetchDocument: Fetch): Fetch =>
  async (input, init) => {
    const response = await fetchDocument(input, init);
    const url = String(input instanceof Request ? input.url : input);
    if (response.status !== 200 || response.redirected || !response.body || !assistantOf(url)) return response;
    // Başlıklar aynen kalır: belgenin ne kadar saklanacağını onlar söyler.
    return new Response(response.body.pipeThrough(rewriting(preferNone)), { status: 200, headers: response.headers });
  };

function preferNone(text: string): string {
  try {
    const document = JSON.parse(text);
    const { token_endpoint_auth_methods_supported: supported, token_endpoint_auth_method: preferred } = document;
    if (preferred === "none" || !Array.isArray(supported) || !supported.includes("none")) return text;
    return JSON.stringify({ ...document, token_endpoint_auth_method: "none" });
  } catch {
    // Bozuk belgeyi kütüphane kendi iletisiyle reddeder.
    return text;
  }
}

/** Boy ve süre sınırını kütüphane gövdeyi okurken koyar: gövde burada sınırsız biriktirilmez, akış olarak kalır. */
function rewriting(rewrite: (text: string) => string): TransformStream<Uint8Array, Uint8Array> {
  let held: Uint8Array[] | undefined = [];
  let size = 0;
  return new TransformStream({
    transform(chunk, out) {
      size += chunk.byteLength;
      if (held) held.push(chunk);
      else out.enqueue(chunk);
      if (held && size > MAX_BYTES) {
        for (const part of held) out.enqueue(part);
        held = undefined;
      }
    },
    flush(out) {
      if (held) out.enqueue(new TextEncoder().encode(rewrite(new TextDecoder().decode(Buffer.concat(held)))));
    },
  });
}
