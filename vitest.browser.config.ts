import { defineConfig } from "vitest/config";

// Derlenmiş sunucuyu gerçek Chrome ile dener; claude.ai'deki istemci belgesi için ağ gerekir.
export default defineConfig({
  test: {
    include: ["tests/browser/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
});
