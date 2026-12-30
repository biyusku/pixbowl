import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../config.ts";

/** API yanıtlarında sitenin sürümünü taşıyan başlık. */
export const SITE_VERSION_HEADER = "Site-Version";

export type SitePage = { html: string; /** Oturum çerezi olmayana: sayfa bunu bilir ve ana sayfada Bugün'ü denemeden tanıtımı açar. */ signedOutHtml: string; version: string; /** Oturumsuz ziyaretçinin ana sayfası (src/web/landing). Yoksa ya da kapalıysa tanıtımı uygulama gösterir. */ landingHtml?: string };

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * Derlenmiş sayfa ve sürümü. Sürüm sayfanın özetidir: içinde betiğin ve biçem dosyasının özetli adları geçtiği
 * için sitenin herhangi bir yeri değişince değişir, yalnızca sunucu değişince değişmez. Sayfaya da yazılır ki
 * açık duran site hangi sürüm olduğunu bilsin (src/web/version.ts). Bir kez, açılışta okunur: sayfa ile
 * başlık hep aynı sürümü söyler. Aydınlatma metnindeki ad ve adres de böyle gelir: depoda değil sunucunun ayarındadır.
 * Geliştirirken derlenmiş site olmayabilir.
 */
export function readSitePage(webRoot: string, { appUrl, landing = false, controller: { name, email } }: Pick<Config, "appUrl" | "controller"> & Partial<Pick<Config, "landing">>): SitePage | undefined {
  const file = join(webRoot, "index.html");
  if (!existsSync(file)) return undefined;
  const source = readFileSync(file, "utf8");
  const version = createHash("sha256").update(source).digest("hex").slice(0, 12);
  const written = { "site-version": version, "controller-name": name, "contact-email": email };
  const metas = Object.entries(written).flatMap(([key, value]) => (value === undefined ? [] : `  <meta name="${key}" content="${escapeHtml(value)}" />\n  `));
  // İşlevle değiştirilir: metindeki "$&" gibi bir dizi özel anlam taşımaz.
  const withImage = (html: string) => html.replace('content="/paylasim.png"', () => `content="${escapeHtml(new URL("/paylasim.png", appUrl).href)}"`);
  const page = withImage(source);
  const landingFile = join(webRoot, "landing/index.html");
  const landingHtml = landing && existsSync(landingFile) ? withImage(readFileSync(landingFile, "utf8")) : undefined;
  const withHead = (tags: string[]) => page.replace("</head>", () => `${tags.join("")}</head>`);
  const signedOut = ['  <meta name="signed-out" content="true" />\n  ', ...(landingHtml ? ['  <meta name="landing" content="true" />\n  '] : [])];
  return { html: withHead(metas), signedOutHtml: withHead([...metas, ...signedOut]), version, landingHtml };
}
