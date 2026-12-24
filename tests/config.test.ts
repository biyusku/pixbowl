import { describe, expect, test } from "vitest";
import { loadConfig } from "../src/server/config.ts";

const valid = {
  APP_URL: "https://beslenme.test",
  DATABASE_URL: "postgres://follow:follow@localhost:5432/follow",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "istemci",
  GOOGLE_CLIENT_SECRET: "gizli-google-anahtari",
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

  test.each(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])("%s eksikse sunucu açılmaz, iletide yalnızca adı geçer", (name) => {
    for (const value of [undefined, ""]) {
      expect(() => loadConfig({ ...valid, [name]: value })).toThrow(
        expect.objectContaining({ message: `Ortam değişkenleri hatalı:\n  ${name}: zorunlu, Google Cloud'dan alınır; adımları README'de` }),
      );
    }
  });

  test("hata iletisi gizli değeri içermez", () => {
    expect(() => loadConfig({ ...valid, BETTER_AUTH_SECRET: "gizli-deger" })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("gizli-deger") }),
    );
  });

  test.each([
    undefined,
    "",
    "./data/app.db",
    "mysql://ad:gizli-parola@sunucu/veri",
    "postgres://ad:gizli-parola@sunucu",
    "postgres://ad:gizli-parola@sunucu:port/veri",
    "postgres://ad:gizli-parola%@sunucu/veri",
  ])("geçersiz DATABASE_URL reddedilir, adres iletide görünmez: %j", (DATABASE_URL) => {
    const message = expect.not.stringMatching(/gizli-parola|sunucu\/veri$/) as string;
    expect(() => loadConfig({ ...valid, DATABASE_URL })).toThrow("DATABASE_URL");
    expect(() => loadConfig({ ...valid, DATABASE_URL })).toThrow(expect.objectContaining({ message }));
  });

  test("DATABASE_URL olduğu gibi kalır", () => {
    const DATABASE_URL = "postgresql://ad:p%40rola@sunucu.internal:5432/veri?sslmode=disable";
    expect(loadConfig({ ...valid, DATABASE_URL }).databaseUrl).toBe(DATABASE_URL);
  });
});
