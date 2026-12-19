import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Sunucu günlükleri yalnızca başarısız testte görünsün.
    silent: "passed-only",
  },
});
