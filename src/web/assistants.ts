import type { AssistantKey } from "../server/assistants.ts";

type Texts = {
  name: string;
  /** "Kime" sorusunun yanıtı; eki ada göre değişir. */
  to: string;
  /** Onay sayfasında, verinin hangi şirkete gittiği. */
  readBy: string;
  /** Bağlama sayfasının 2. adımı. */
  add: { step: string; how: string; url: string; open: string; note: string };
};

/**
 * Bağlanabilen asistanların sitedeki sözleri. Hangi istemcinin hangisi olduğunu server/assistants.ts söyler.
 *
 * Adres ve düğme adları asistanların kendi arayüzündendir, yardım sayfalarından okundu, ChatGPT'ninki gerçek hesapla
 * denenmedi: https://support.claude.com/en/articles/11175166 (24.12.2026),
 * https://developers.openai.com/apps-sdk/deploy/connect-chatgpt (30.12.2026). ChatGPT'de kimin ekleyebildiği için OpenAI'nin
 * sayfaları birbirini tutmuyor: plan adı yazılmaz.
 */
export const ASSISTANTS: Record<AssistantKey, Texts> = {
  claude: {
    name: "Claude",
    to: "Claude’a",
    readBy: "Okudukları Claude’un şirketi Anthropic’e gider.",
    add: {
      step: "Claude’da bağlayıcı ekle",
      how: "“+ Add”, sonra “Add custom connector” seç, adresi yapıştır.",
      url: "https://claude.ai/customize/connectors",
      open: "Claude’u aç",
      note: "Ücretsiz hesap da olur. Sonra telefonundaki Claude’da da çalışır.",
    },
  },
  chatgpt: {
    name: "ChatGPT",
    to: "ChatGPT’ye",
    readBy: "Okudukları ChatGPT’nin şirketi OpenAI’a gider.",
    add: {
      step: "ChatGPT’ye ekle",
      how: "Artı düğmesine bas, “Add custom MCP server” seç, adresi yapıştır, “Create as a plugin”e bas.",
      url: "https://chatgpt.com/plugins",
      open: "ChatGPT’yi aç",
      note: "Bu seçenek her ChatGPT hesabında yok. Göremiyorsan Claude’un ücretsiz hesabıyla bağlayabilirsin.",
    },
  },
};
