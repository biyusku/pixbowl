import { Hono } from "hono";
import type { Auth } from "../auth/auth.ts";
import { GOOGLE_RETURN_PATH, returnFromGoogle } from "../auth/google.ts";
import { limitAuth } from "./limits.ts";

/**
 * Kimlik kütüphanesinin dışarıya açık uçları. Kütüphanenin geri kalanı (e-posta ve ad değiştirme, hesap bağlama, oturum
 * listesi, istemci yönetimi) kullanılmadığı için kapalıdır; sürümüyle gelen yeni bir uç da kendiliğinden açılmaz. `/token` özellikle
 * kapalı kalmalı: verdiği oturum belirteci Claude'un erişim belirteciyle aynı anahtarla imzalanır.
 */
export const AUTH_ENDPOINTS = [
  "/sign-in/social",
  "/sign-out",
  "/get-session",
  "/oauth2/authorize",
  "/oauth2/consent",
  "/oauth2/token",
  // Metadata'da duyurulanlar.
  "/oauth2/introspect",
  "/oauth2/revoke",
  "/jwks",
] as const;

export function createAuthEndpoints(auth: Auth) {
  const endpoints = new Hono();
  endpoints.use("/api/auth/*", limitAuth());
  endpoints.get(GOOGLE_RETURN_PATH, (c) => returnFromGoogle(auth, c.req.raw));
  for (const path of AUTH_ENDPOINTS) endpoints.all(`/api/auth${path}`, (c) => auth.handler(c.req.raw));
  endpoints.all("/api/auth/*", (c) => c.json({ code: "not_found", message: "Böyle bir uç yok." }, 404));
  return endpoints;
}
