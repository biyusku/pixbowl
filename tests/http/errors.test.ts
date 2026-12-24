import { expect, onTestFinished, test, vi } from "vitest";
import { authLogger } from "../../src/server/auth/log.ts";
import { MCP_URL, obtainTokens, requestToken, startApp } from "../helpers.ts";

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

test("hesap tablolarındaki hata da genel ileti döner; oturum anahtarı, ad ve e-posta günlüğe yazılmaz", async () => {
  const app = await startApp();
  const { refresh_token = "" } = await obtainTokens(app, { userId: "gizli-kimlik" });
  const cookie = await app.signIn("gizli-kimlik");
  const token = decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0] ?? "";
  const written: string[] = [];
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void written.push(args.map((arg) => (arg instanceof Error ? `${arg.stack} ${JSON.stringify(arg)}` : String(arg))).join(" ")));
  }
  onTestFinished(() => void vi.restoreAllMocks());
  for (const table of ["session", '"user"', "oauth_refresh_token"]) {
    await app.db.$client.query(`alter table ${table} rename to gizli_tablo`);
    const responses = [
      await app.fetch("/api/meta", { headers: { cookie } }),
      await app.fetch("/api/auth/get-session", { headers: { cookie } }),
    ].map(async (response) => `${response.status} ${await response.text()}`);
    const refreshed = await requestToken(app, { grant_type: "refresh_token", refresh_token, resource: MCP_URL });
    await app.db.$client.query(`alter table gizli_tablo rename to ${table}`);
    const answers = (await Promise.all(responses)).join() + JSON.stringify(refreshed);
    expect(answers, table).toContain("500");
    expect(answers, table).not.toMatch(/gizli_tablo|select |params/);
  }
  const logged = written.join("\n");
  expect(logged).toContain('"event":"auth_error"');
  for (const secret of [token, refresh_token, "gizli-kimlik", "gizli_tablo", "@ornek.test", "select ", "params"]) {
    expect(secret.length).toBeGreaterThan(5);
    expect(logged).not.toContain(secret);
  }
});

test("kimlik kütüphanesinin iletisinden yalnızca ilk satır, adresler silinerek yazılır", () => {
  const written = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => void vi.restoreAllMocks());
  authLogger?.log?.("error", "Hesap bağlanamadı: deniz@ornek.test\nparams: gizli-oturum", { email: "deniz@ornek.test" });
  expect(written.mock.calls).toEqual([[JSON.stringify({ event: "auth", level: "error", message: "Hesap bağlanamadı: [adres]" })]]);
});
