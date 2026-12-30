import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/*.test.ts", "tests/services/*.test.ts", "tests/http/*.test.ts", "tests/tools/*.test.ts", "tests/web/*.test.ts", "tests/landing/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/clock.ts"],
    // Sunucu günlükleri yalnızca başarısız testte görünsün.
    silent: "passed-only",
  },
});
