import { existsSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Geliştirirken de yayındaki gibi tek adres olsun diye 3000'i Vite dinler, gerisini sunucuya iletir.
// OAuth adrese bağlı olduğu için iki ayrı adres kullanmak akışı bozardı.
const server = "http://localhost:3001";

// Karşılama sayfası yalnızca yayındaki depoda durur; klasörü yoksa ana adres uygulamayı açar.
const landing = "src/web/landing/index.html";

export default defineConfig({
  root: "src/web",
  plugins: [react(), tailwindcss()],
  // Küçük dosyalar data: adresi olarak gömülürse içerik güvenliği politikası yazı tipini engeller.
  build: { outDir: "../../dist/web", emptyOutDir: true, assetsInlineLimit: 0, rolldownOptions: { input: ["src/web/index.html", ...(existsSync(landing) ? [landing] : [])] } },
  server: {
    port: 3000,
    strictPort: true,
    // "/api" yazılsaydı sitenin kendi kaynağı olan /api.ts de sunucuya giderdi.
    // Ana adresin nereye gittiğini de sunucu bilir.
    proxy: { "^/(\\?|$)": server, "^/api/": server, "/mcp": server, "/.well-known": server, "/health": server },
  },
});
