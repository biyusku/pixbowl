import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../config.ts";
import { LANDING_TR } from "./pages.ts";

/** API yanıtlarında sitenin sürümünü taşıyan başlık. */
export const SITE_VERSION_HEADER = "Site-Version";

export type SitePage = { html: string; /** Oturum çerezi olmayana. */ signedOutHtml: string };
export type Site = SitePage & { version: string; /** Karşılama sayfası (src/web/landing). Derlenmemişse ya da kapalıysa yoktur. */ landing?: SitePage };

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);

/** `<!-- ad -->` ile `<!-- /ad -->` arasında kalan bölümler sayfadan çıkar. */
const without = (html: string, name: string) => html.replace(new RegExp(`\\s*<!-- ${name} -->.*?<!-- /${name} -->`, "gs"), "");

/**
 * Derlenmiş sayfa ve sürümü. Sürüm sayfanın özetidir: içinde betiğin ve biçem dosyasının özetli adları geçtiği
 * için sitenin herhangi bir yeri değişince değişir, yalnızca sunucu değişince değişmez. Sayfaya da yazılır ki
 * açık duran site hangi sürüm olduğunu bilsin (src/web/version.ts). Bir kez, açılışta okunur: sayfa ile
 * başlık hep aynı sürümü söyler. Aydınlatma metnindeki ad ve adres de böyle gelir: depoda değil sunucunun ayarındadır.
 * Geliştirirken derlenmiş site olmayabilir.
 */
export function readSitePage(webRoot: string, { appUrl, landing = false, controller: { name, email } }: Pick<Config, "appUrl" | "controller"> & Partial<Pick<Config, "landing">>): Site | undefined {
  const file = join(webRoot, "index.html");
  if (!existsSync(file)) return undefined;
  const source = readFileSync(file, "utf8");
  const version = createHash("sha256").update(source).digest("hex").slice(0, 12);
  const written = { "site-version": version, "controller-name": name, "contact-email": email };
  const metas = Object.entries(written).flatMap(([key, value]) => (value === undefined ? [] : `  <meta name="${key}" content="${escapeHtml(value)}" />\n  `));
  // İşlevle değiştirilir: metindeki "$&" gibi bir dizi özel anlam taşımaz.
  const withHead = (html: string, tags: string[]) => html.replace("</head>", () => `${tags.join("")}</head>`);
  const fullAddress = (path: string) => escapeHtml(new URL(path, appUrl).href);
  /** Paylaşım görseli tam adres ister. */
  const withImage = (html: string) => html.replace('content="/share.png"', () => `content="${fullAddress("/share.png")}"`);
  const page = withHead(withImage(source), metas);
  const landingFile = join(webRoot, "landing/index.html");
  const landingPage = landing && existsSync(landingFile) ? withHead(withImage(readFileSync(landingFile, "utf8")), [`  <link rel="canonical" href="${fullAddress(LANDING_TR)}" />\n  `]) : undefined;
  return {
    html: page,
    // Sayfa bunu bilir ve Bugün'ü denemeden tanıtımı açar.
    signedOutHtml: withHead(page, ['  <meta name="signed-out" content="true" />\n  ']),
    version,
    landing: landingPage === undefined ? undefined : { html: without(landingPage, "signed-out"), signedOutHtml: without(landingPage, "signed-in") },
  };
}
