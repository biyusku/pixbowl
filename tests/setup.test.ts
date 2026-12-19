import { describe, expect, test } from "vitest";
import * as schema from "../src/server/db/auth-schema.ts";
import { APP_URL, SETUP_TOKEN, startApp, type TestApp } from "./helpers.ts";

const registerOptions = (app: TestApp, headers: Record<string, string> = {}) =>
  app.fetch("/api/auth/passkey/generate-register-options", { headers });

const verifyRegistration = (app: TestApp, headers: Record<string, string> = {}) =>
  app.fetch("/api/auth/passkey/verify-registration", {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json", ...headers },
    body: JSON.stringify({ response: {} }),
  });

describe("passkey kaydı", () => {
  test("doğru anahtarla kayıt seçenekleri verilir ama kullanıcı henüz oluşmaz", async () => {
    const app = await startApp({ setupToken: SETUP_TOKEN });
    const response = await registerOptions(app, { "x-setup-token": SETUP_TOKEN });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      rp: { id: "beslenme.test" },
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    expect(app.db.select().from(schema.user).all()).toEqual([]);
  });

  test.each([
    ["anahtar yok", SETUP_TOKEN, {}],
    ["anahtar yanlış", SETUP_TOKEN, { "x-setup-token": `${SETUP_TOKEN}x` }],
    ["anahtar boş", SETUP_TOKEN, { "x-setup-token": "" }],
    ["değişken tanımsız", undefined, { "x-setup-token": SETUP_TOKEN }],
    ["değişken tanımsız, anahtar yok", undefined, {}],
  ])("%s: iki kayıt ucu da reddeder", async (_name, setupToken, headers) => {
    const app = await startApp({ setupToken });
    expect((await registerOptions(app, headers)).status).toBe(403);
    expect((await verifyRegistration(app, headers)).status).toBe(403);
  });

  test("açık oturum, kurulum anahtarının yerine geçmez", async () => {
    for (const setupToken of [SETUP_TOKEN, undefined]) {
      const app = await startApp({ setupToken });
      const cookie = await app.signIn();
      // Çerezin gerçekten geçerli olduğunu göster; yoksa aşağıdaki 403 bir şey kanıtlamaz.
      expect(await (await app.fetch("/api/auth/get-session", { headers: { cookie } })).json()).toMatchObject({
        user: { id: "owner" },
      });
      expect((await registerOptions(app, { cookie })).status).toBe(403);
      expect((await verifyRegistration(app, { cookie })).status).toBe(403);
    }
  });

  test("kurulum sayfası kaydın açık olup olmadığını öğrenir", async () => {
    const status = async (setupToken?: string) => (await (await startApp({ setupToken })).fetch("/api/setup")).json();
    expect(await status(SETUP_TOKEN)).toEqual({ open: true });
    expect(await status()).toEqual({ open: false });
  });
});

describe("tek kullanıcı", () => {
  test("e-postayla kayıt olunamaz", async () => {
    const app = await startApp({ setupToken: SETUP_TOKEN });
    const response = await app.fetch("/api/auth/sign-up/email", {
      method: "POST",
      headers: { origin: APP_URL, "content-type": "application/json" },
      body: JSON.stringify({ name: "Biri", email: "biri@ornek.com", password: "uzun-bir-parola-123" }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(app.db.select().from(schema.user).all()).toEqual([]);
  });

  test("kütüphanenin kendi kullanıcı oluşturma yolu kapalıdır", async () => {
    const app = await startApp();
    const { internalAdapter } = await app.auth.$context;
    await internalAdapter.createUser({ name: "Biri", email: "biri@ornek.com" }, { method: "email" }).catch(() => null);
    expect(app.db.select().from(schema.user).all()).toEqual([]);
  });
});
