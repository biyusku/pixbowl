import type { Actor } from "./services/write.ts";

type Known = {
  /** Geçmişe ve kayda yazılan değer. */
  key: Exclude<Actor, "manual">;
  name: string;
  /** İstemci belgesinin durabileceği adresler. */
  document: RegExp;
  /** Tarayıcıdan gelen MCP isteğinin kökeni olabilecek alan adları. */
  hosts: readonly string[];
};

/**
 * Bağlanabilen asistanların tek listesi. Bir asistan, belgesinin adresini kendi resmî kaynağında gördüğümüzde girer; sitedeki
 * adları ve bağlama adımları web/connect/assistants.ts'tedir.
 */
export const ASSISTANTS = [
  // claude.ai ve Claude Code belgelerinin ikisi de burada durur.
  { key: "claude", name: "Claude", document: /^https:\/\/claude\.ai\/\S*$/, hosts: ["claude.ai", "claude.com"] },
  // İkinci adresi ChatGPT, sabit olanı kullanamadığında ister: https://developers.openai.com/plugins/build/auth
  { key: "chatgpt", name: "ChatGPT", document: /^https:\/\/chatgpt\.com\/oauth\/([\w-]+\/)?client\.json$/, hosts: ["chatgpt.com"] },
] as const satisfies readonly Known[];

export type Assistant = (typeof ASSISTANTS)[number];

/** İstemci kimliğinin asistanı. İstemcinin kendi beyan ettiği ada bakılmaz: onu herkes yazabilir. */
export const assistantOf = (clientId: string): Assistant | undefined => ASSISTANTS.find(({ document }) => document.test(clientId));

/**
 * Bağlantının gösterilen adı. Asistanın kendi belgesindeki ad onunla başlıyorsa olduğu gibi kalır ("Claude Code"). Listede
 * olmayan istemci kendini ne diye tanıtırsa tanıtsın adresiyle anılır.
 */
export function connectionName(clientId: string, declared: string | null): string {
  const assistant = assistantOf(clientId);
  if (assistant) return declared?.startsWith(assistant.name) ? declared : assistant.name;
  return URL.canParse(clientId) ? new URL(clientId).host : "Bilinmeyen uygulama";
}
