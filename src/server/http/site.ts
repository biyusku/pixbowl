import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../config.ts";

/** API yanıtlarında sitenin sürümünü taşıyan başlık. */
export const SITE_VERSION_HEADER = "Site-Version";

export type SitePage = { html: string; version: string };

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * Derlenmiş sayfa ve sürümü. Sürüm sayfanın özetidir: içinde betiğin ve biçem dosyasının özetli adları geçtiği
 * için sitenin herhangi bir yeri değişince değişir, yalnızca sunucu değişince değişmez. Sayfaya da yazılır ki
 * açık duran site hangi sürüm olduğunu bilsin (src/web/version.ts). Bir kez, açılışta okunur: sayfa ile
 * başlık hep aynı sürümü söyler. Aydınlatma metnindeki ad ve adres de böyle gelir: depoda değil sunucunun ayarındadır.
 * Geliştirirken derlenmiş site olmayabilir.
 */
export function readSitePage(webRoot: string, { name, email }: Config["controller"]): SitePage | undefined {
  const file = join(webRoot, "index.html");
  if (!existsSync(file)) return undefined;
  const source = readFileSync(file, "utf8");
  const version = createHash("sha256").update(source).digest("hex").slice(0, 12);
  const written = { "site-version": version, "controller-name": name, "contact-email": email };
  const metas = Object.entries(written).flatMap(([key, value]) => (value === undefined ? [] : `  <meta name="${key}" content="${escapeHtml(value)}" />\n  `));
  // İşlevle değiştirilir: metindeki "$&" gibi bir dizi özel anlam taşımaz.
  return { html: source.replace("</head>", () => `${metas.join("")}</head>`), version };
}
