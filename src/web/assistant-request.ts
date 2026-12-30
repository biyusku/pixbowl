import { assistantOf } from "../server/assistants.ts";
import { ASSISTANTS } from "./assistants.ts";

const search = () => new URLSearchParams(location.search);

/** Asistanını bağlayan kişi giriş, kayıt ve ilk açılış sayfalarına, adresinde isteğin imzalı sorgusuyla gelir. */
export const isConnecting = () => search().has("sig");
/** Sunucuya gidecek hali; asistandan gelinmediyse yok. */
export const signedRequest = () => (isConnecting() ? location.search.slice(1) : undefined);

/** İsteyen asistanın sözleri. İmzaya sunucu bakar; burada yalnızca cümlede adı geçer, tanınmazsa genel söylenir. */
export function askingAssistant(): { name: string; to: string } {
  const assistant = assistantOf(search().get("client_id") ?? "");
  return assistant ? ASSISTANTS[assistant.key] : { name: "AI asistanın", to: "AI asistanına" };
}
