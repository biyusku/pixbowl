import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Geliştirirken de yayındaki gibi tek adres olsun diye 3000'i Vite dinler, gerisini sunucuya iletir.
// Passkey ve OAuth adrese bağlı olduğu için iki ayrı adres kullanmak akışı bozardı.
const server = "http://localhost:3001";

export default defineConfig({
  root: "src/web",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    port: 3000,
    strictPort: true,
    proxy: { "/api": server, "/mcp": server, "/.well-known": server, "/health": server },
  },
});
