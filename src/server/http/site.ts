import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** API yanıtlarında sitenin sürümünü taşıyan başlık. */
export const SITE_VERSION_HEADER = "Site-Version";

export type SitePage = { html: string; version: string };

/**
 * Derlenmiş sayfa ve sürümü. Sürüm sayfanın özetidir: içinde betiğin ve biçem dosyasının özetli adları geçtiği
 * için sitenin herhangi bir yeri değişince değişir, yalnızca sunucu değişince değişmez. Sayfaya da yazılır ki
 * açık duran site hangi sürüm olduğunu bilsin (src/web/version.ts). Bir kez, açılışta okunur: sayfa ile
 * başlık hep aynı sürümü söyler. Geliştirirken derlenmiş site olmayabilir.
 */
export function readSitePage(webRoot: string): SitePage | undefined {
  const file = join(webRoot, "index.html");
  if (!existsSync(file)) return undefined;
  const source = readFileSync(file, "utf8");
  const version = createHash("sha256").update(source).digest("hex").slice(0, 12);
  return { html: source.replace("</head>", `  <meta name="site-version" content="${version}" />\n  </head>`), version };
}
