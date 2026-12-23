import { expect, onTestFinished, test, vi } from "vitest";
import { startApp } from "../helpers.ts";

test("beklenmeyen istisna 500 ve genel ileti döner; ayrıntısı ne yanıta ne günlüğe yazılır", async () => {
  const app = await startApp();
  const cookie = await app.signIn();
  // Oturum okunur, servisin sorgusu ise tablo olmadığı için hata alır.
  await app.db.$client.query("alter table foods rename to gizli_tablo");
  onTestFinished(async () => void (await app.db.$client.query("alter table gizli_tablo rename to foods")));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await app.fetch("/api/foods?query=gizli+kebap", { headers: { cookie } });
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ code: "internal_error", message: "Sunucuda beklenmeyen bir hata oluştu." });
  const logged = log.mock.calls.flat().join("\n");
  log.mockRestore();
  expect(logged).toContain('"event":"http_error","method":"GET","path":"/api/foods"');
  expect(logged).toContain("foods.ts");
  expect(logged).not.toMatch(/kebap|gizli_tablo|select/);
});
