import { createHmac } from "node:crypto";
import type { Auth } from "../src/server/auth/auth.ts";

/**
 * Google'a gitmeden oturum açar ve tarayıcının taşıyacağı çerezi verir. Doğrudan veritabanına yazar, imza için sunucunun
 * gizli anahtarını ister; üretim kodunda karşılığı yoktur. Testler ve `pnpm sample` kullanır.
 */
export async function openSession(auth: Auth, secret: string, userId: string): Promise<{ name: string; value: string }> {
  const { internalAdapter, authCookies } = await auth.$context;
  const { token } = await internalAdapter.createSession(userId);
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return { name: authCookies.sessionToken.name, value: encodeURIComponent(`${token}.${signature}`) };
}
