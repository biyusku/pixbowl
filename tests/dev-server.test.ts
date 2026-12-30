import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";
import { expect, test } from "vitest";
import viteConfig from "../vite.config.ts";

test("geliştirirken sunucunun yolları ona, sitenin kaynak dosyaları Vite'a gider", async () => {
  const api = createHttpServer((request, response) => response.end(`sunucu ${request.url}`)).listen(0, "127.0.0.1");
  await new Promise((resolve) => api.once("listening", resolve));
  const address = api.address();
  const target = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const proxy = Object.fromEntries(Object.keys(viteConfig.server?.proxy ?? {}).map((path) => [path, target]));
  // Ortak önbellek kullanılsaydı o sırada açık olan `pnpm dev` bozulurdu.
  const cacheDir = mkdtempSync(join(tmpdir(), "vite-"));
  const vite = await createServer({
    ...viteConfig,
    cacheDir,
    configFile: false,
    logLevel: "silent",
    server: { ...viteConfig.server, proxy, host: "127.0.0.1", port: 0, strictPort: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await vite.listen();
    const read = async (path: string) => (await fetch(new URL(path, vite.resolvedUrls?.local[0]))).text();
    for (const path of ["/", "/?gun=2026-12-28", "/api/meta", "/api/auth/get-session", "/api/summary?period=day", "/mcp", "/.well-known/a", "/health"]) {
      expect(await read(path)).toBe(`sunucu ${path}`);
    }
    for (const file of readdirSync("src/web").filter((name) => /\.tsx?$/.test(name))) {
      expect(await read(`/${file}`), file).not.toBe(`sunucu /${file}`);
    }
  } finally {
    await vite.close();
    api.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
});
