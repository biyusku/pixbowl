import { describe, expect, test } from "vitest";
import { loadConfig } from "../src/server/config.ts";

const valid = {
  APP_URL: "https://beslenme.test",
  DATABASE_PATH: "/data/app.db",
  BETTER_AUTH_SECRET: "x".repeat(32),
};

describe("loadConfig", () => {
  test("bütün adresleri APP_URL'den türetir", () => {
    expect(loadConfig({ ...valid, APP_URL: "https://Beslenme.Test/" })).toMatchObject({
      appUrl: "https://beslenme.test",
      mcpUrl: "https://beslenme.test/mcp",
      rpId: "beslenme.test",
      port: 3000,
      setupToken: undefined,
    });
  });

  test("boş SETUP_TOKEN tanımsız sayılır, kısa olan reddedilir", () => {
    expect(loadConfig({ ...valid, SETUP_TOKEN: "" }).setupToken).toBeUndefined();
    expect(() => loadConfig({ ...valid, SETUP_TOKEN: "kisa" })).toThrow("SETUP_TOKEN");
  });

  test.each(["http://ornek.com", "https://ornek.com/yol", "ornek.com", "", undefined])(
    "geçersiz APP_URL reddedilir: %j",
    (APP_URL) => {
      expect(() => loadConfig({ ...valid, APP_URL })).toThrow("APP_URL");
    },
  );

  test("hata iletisi gizli değeri içermez", () => {
    expect(() => loadConfig({ ...valid, BETTER_AUTH_SECRET: "gizli-deger" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("gizli-deger") }),
    );
  });

  test("Railway'de veritabanı volume dışında kalacaksa açılmaz", () => {
    const railway = { ...valid, RAILWAY_ENVIRONMENT_NAME: "production" };
    expect(() => loadConfig(railway)).toThrow("volume bağlı değil");
    expect(() => loadConfig({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: "/veri" })).toThrow("/veri/app.db");
    expect(() => loadConfig({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: "/dat" })).toThrow("/dat/app.db");
    expect(loadConfig({ ...railway, RAILWAY_VOLUME_MOUNT_PATH: "/data" }).databasePath).toBe("/data/app.db");
  });
});
