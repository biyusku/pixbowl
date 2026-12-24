import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import type { Config } from "../config.ts";
import * as schema from "../db/auth-schema.ts";
import { type Db, writeTransaction } from "../db/client.ts";
import { OAUTH_SCOPES } from "../scopes.ts";
import { startUser } from "../services/new-user.ts";
import { isClientDocumentAllowed } from "./client-origin.ts";
import { googleProvider, keepEmailIfTaken, requireVerifiedEmail, WITHOUT_TOKENS } from "./google.ts";
import { authLogger } from "./log.ts";
import { newAccounts } from "./new-account.ts";
import { isSetupAllowed } from "./setup-token.ts";

/**
 * Tek kullanıcının kimliği sabittir. Böylece "en fazla bir kullanıcı" kuralını uygulama kodu değil,
 * veritabanının birincil anahtarı sağlar.
 */
export const OWNER_ID = "owner";
const OWNER_NAME = "Sahip";

/** Tek kullanıcıyı, yoksa, profili ve hedefleriyle birlikte açar. */
export const createOwner = (db: Db): Promise<void> =>
  writeTransaction(db, async (tx) => {
    const created = await tx
      .insert(schema.user)
      .values({ id: OWNER_ID, name: OWNER_NAME, email: "owner@localhost" })
      .onConflictDoNothing()
      .returning({ id: schema.user.id });
    if (created.length > 0) await startUser(tx, OWNER_ID);
  });

const REGISTRATION_PATHS = new Set(["/passkey/generate-register-options", "/passkey/verify-registration"]);

export type AuthDeps = {
  config: Config;
  db: Db;
  /** Yalnızca testler değiştirir: Claude'un istemci belgesi ağa çıkmadan verilebilsin diye. */
  fetchClientMetadata?: typeof fetchClientMetadataResource;
};

export function createAuth({ config, db, fetchClientMetadata = fetchClientMetadataResource }: AuthDeps) {
  const assertSetupAllowed = (headers: Headers | undefined) => {
    if (!isSetupAllowed(config.setupToken, headers)) {
      throw new APIError("FORBIDDEN", { message: "Passkey kaydı kapalı ya da kurulum anahtarı yanlış" });
    }
  };

  const accounts = newAccounts(db);

  return betterAuth({
    appName: "Beslenme Takibi",
    baseURL: config.appUrl,
    secret: config.secret,
    database: drizzleAdapter(accounts.database, { provider: "pg", schema, transaction: true }),
    // Oturum JWT'leri erişim belirteçleriyle aynı anahtarla imzalanır; bu uç açık kalırsa
    // oturum JWT'si erişim belirteci yerine kullanılmaya çalışılabilir.
    disabledPaths: ["/token"],
    // Beklenmeyen hata uygulamaya çıkar ve orada yazılır; yoksa kütüphane onu günlüğe olduğu gibi basar.
    onAPIError: { errorURL: "/hata", throw: true },
    logger: authLogger,
    // Sınırı http/limits.ts koyar: kütüphaneninki 10 saniyede 3 giriştir ve `Retry-After` göndermez.
    rateLimit: { enabled: false },
    advanced: {
      // Dönüş adresi yalnızca bu sitenin içi olabilir. Kütüphane bu denetimleri test ortamında kendiliğinden kapatır.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      // Çerezin güvenliği NODE_ENV'e değil gerçek adrese bağlı olsun.
      useSecureCookies: config.appUrl.startsWith("https:"),
      // Railway istemci adresini bu başlıkta verir. X-Forwarded-For'u istemci kendisi de yollayabilir.
      ipAddress: { ipAddressHeaders: ["x-real-ip"] },
    },
    hooks: {
      // `resolveUser` yalnızca oturum yokken çağrılır. Kural oturum açıkken de geçerli olsun diye
      // denetim burada, iki kayıt ucunun da önünde yapılır.
      before: createAuthMiddleware(async (ctx) => {
        if (REGISTRATION_PATHS.has(ctx.path)) assertSetupAllowed(ctx.headers);
      }),
    },
    databaseHooks: {
      user: {
        create: { before: requireVerifiedEmail },
        update: { before: async (data) => keepEmailIfTaken(db, data) },
      },
      account: {
        create: {
          before: async ({ userId }) => {
            await accounts.start(userId);
            return { data: WITHOUT_TOKENS };
          },
        },
      },
    },
    socialProviders: { google: googleProvider(config) },
    // Hesap birleştirme kapalı: aynı e-postayla gelen başka bir Google hesabı var olan hesaba bağlanmaz.
    account: { accountLinking: { enabled: false }, updateAccountOnSignIn: false },
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: "/giris",
        consentPage: "/onay",
        resource: config.mcpUrl,
        scopes: [...OAUTH_SCOPES],
        grantTypes: ["authorization_code", "refresh_token"],
        // private_key_jwt de duyurulursa Claude ikinci bir istemci belgesiyle imzalı bildirim yoluna
        // geçebiliyor. Yalnızca uçtan uca denenmiş yol duyurulur.
        advertisedMetadata: { token_endpoint_auth_methods_supported: ["none"] },
        // Eklentinin varsayılanı 30 sn: bu sürede eski yenileme belirteci de geçerli sayılır.
        // İstemciler gizli anahtarsız olduğu için çalınan bir belirteci durduran başka bir şey yok.
        refreshTokenReuseInterval: 0,
        // İstemciler yalnızca CIMD ile tanınır; istemci ve kaynak yönetimi uçları kullanılmıyor.
        clientPrivileges: async () => false,
        resourcePrivileges: async () => false,
      }),
      cimd({
        fetchClientMetadataResource: fetchClientMetadata,
        metadataProfile: "mcp-2026-07-28",
        // Belge indirilmeden ve `oauth_client`'a satır yazılmadan önce çağrılır.
        isMetadataDocumentUrlAllowed: isClientDocumentAllowed,
      }),
      passkey({
        rpID: config.rpId,
        rpName: "Beslenme Takibi",
        origin: config.appUrl,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration: {
          requireSession: false,
          resolveUser: async ({ ctx }) => {
            assertSetupAllowed(ctx.headers);
            return { id: OWNER_ID, name: OWNER_NAME };
          },
          // Kullanıcı, passkey doğrulandıktan sonra yazılır: yarım kalan kurulum iz bırakmaz.
          afterVerification: async () => {
            await createOwner(db);
            return { userId: OWNER_ID };
          },
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
