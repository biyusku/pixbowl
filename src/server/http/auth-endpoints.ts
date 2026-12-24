import { Hono } from "hono";
import type { Auth } from "../auth/auth.ts";
import { forgetLeftovers } from "../auth/connections.ts";
import { askEveryTime, readConsentRequest, shownUserId } from "../auth/consent.ts";
import { GOOGLE_RETURN_PATH, returnFromGoogle } from "../auth/google.ts";
import type { Attempts } from "../auth/attempts.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { limitAuth } from "./limits.ts";
import { addPasswordEndpoints } from "./password-endpoints.ts";

/**
 * Kimlik kütüphanesinin dışarıya açık uçları. Kütüphanenin geri kalanı (e-posta ve ad değiştirme, hesap bağlama, oturum
 * listesi, istemci yönetimi) kullanılmadığı için kapalıdır; sürümüyle gelen yeni bir uç da kendiliğinden açılmaz. `/token` özellikle
 * kapalı kalmalı: verdiği oturum belirteci Claude'un erişim belirteciyle aynı anahtarla imzalanır.
 */
const PLAIN_ENDPOINTS = [
  "/sign-in/social",
  "/sign-out",
  "/get-session",
  "/oauth2/token",
  // Metadata'da duyurulanlar.
  "/oauth2/introspect",
  "/oauth2/revoke",
  "/jwks",
] as const;

type Deps = { auth: Auth; config: Config; db: Db; attempts: Attempts };

export function createAuthEndpoints({ auth, config, db, attempts }: Deps) {
  const endpoints = new Hono();
  const limit = limitAuth();
  endpoints.use("/api/auth/*", limit);
  endpoints.use("/api/consent", limit);
  // Onay sayfasının verisi: izin isteyen kim, hangi hesaba bağlanacak.
  endpoints.get("/api/consent", async (c) => {
    const request = await readConsentRequest(auth, db, new URL(c.req.url).searchParams, c.req.raw.headers);
    return request ? c.json(request) : c.json({ error: "invalid_request" }, 400);
  });
  endpoints.get(GOOGLE_RETURN_PATH, (c) => returnFromGoogle(auth, c.req.raw));
  endpoints.get("/api/auth/oauth2/authorize", (c) => auth.handler(askEveryTime(c.req.raw)));
  endpoints.post("/api/auth/oauth2/consent", async (c) => {
    const userId = await shownUserId(auth, c.req.raw.headers);
    if (!userId) return c.json({ code: "account_changed", message: "Oturumdaki hesap, sayfada görünen hesap değil." }, 409);
    await forgetLeftovers({ db, userId });
    return auth.handler(c.req.raw);
  });
  addPasswordEndpoints(endpoints, { auth, config, db, attempts });
  for (const path of PLAIN_ENDPOINTS) endpoints.all(`/api/auth${path}`, (c) => auth.handler(c.req.raw));
  endpoints.all("/api/auth/*", (c) => c.json({ code: "not_found", message: "Böyle bir uç yok." }, 404));
  return endpoints;
}
