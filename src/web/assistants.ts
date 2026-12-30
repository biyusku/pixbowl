import type { AssistantKey } from "../server/assistants.ts";

/** Bağlanabilen asistanların sitede yazılışı. Hangi istemcinin hangisi olduğunu sunucu söyler. */
export const ASSISTANTS: Record<AssistantKey, { name: string }> = {
  claude: { name: "Claude" },
  chatgpt: { name: "ChatGPT" },
};
