import { expect, test, vi } from "vitest";
import { startApp } from "../helpers.ts";

test("beklenmeyen istisna 500 ve genel ileti döner; ayrıntısı ne yanıta ne günlüğe yazılır", async () => {
  const app = await startApp();
  app.sqlite.close();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await app.fetch("/health?gizli=kebap");
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ code: "internal_error", message: "Sunucuda beklenmeyen bir hata oluştu." });
  const logged = log.mock.calls.flat().join("\n");
  log.mockRestore();
  expect(logged).toContain('"event":"http_error","method":"GET","path":"/health"');
  expect(logged).toContain("app.ts");
  expect(logged).not.toMatch(/kebap|database connection/);
});
