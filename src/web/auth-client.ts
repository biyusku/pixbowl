import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { createAuthClient } from "better-auth/client";

/** `oauthProviderClient`, adres çubuğundaki imzalı OAuth sorgusunu isteklere kendiliğinden ekler. */
export const authClient = createAuthClient({ plugins: [oauthProviderClient()] });
