import { useState } from "react";
import { PAGE } from "../server/http/pages.ts";
import { authClient } from "./auth-client.ts";

/** Çıkış; olmazsa kişi nerede olduğunu bilsin diye `failed` söyler. */
export function useSignOut() {
  const [failed, setFailed] = useState(false);
  async function signOut() {
    setFailed(false);
    // Ağ hatasında istemci fırlatır.
    const { error } = await authClient.signOut().catch(() => ({ error: true }));
    if (error) setFailed(true);
    else location.assign(PAGE.signIn);
  }
  return { signOut, failed };
}

export const SIGN_OUT_FAILED = "Çıkış yapılamadı. Bağlantını denetleyip yeniden dene.";
