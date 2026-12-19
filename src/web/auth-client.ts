import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

/** `oauthProviderClient`, adres çubuğundaki imzalı OAuth sorgusunu isteklere kendiliğinden ekler. */
export const authClient = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });

/** Kurulum anahtarını her istekte başlıkta taşıyan istemci. Anahtar hiçbir yere kaydedilmez. */
export const createSetupClient = (setupToken: string) =>
  createAuthClient({
    plugins: [passkeyClient()],
    fetchOptions: { headers: { "x-setup-token": setupToken } },
  });
