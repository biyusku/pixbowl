/** Google ile giren bir tarayıcının hızlı testlerdeki hali: çerez tutar, yönlendirmeleri kendisi izlemez. */
import { chooseAccount, type Person } from "./google.ts";
import { APP_URL, type TestApp } from "./helpers.ts";

/** Tarayıcı her sayfa geçişinde bunları gönderir; kütüphane yanıtını (yönlendirme mi JSON mu) buna göre seçer. */
const NAVIGATION = { accept: "text/html", "sec-fetch-mode": "navigate" };

export function openVisitor(app: TestApp) {
  const jar = new Map<string, string>();

  const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

  async function visit(url: string | URL, init: RequestInit = {}) {
    const cookie = cookieHeader();
    const response = await app.fetch(url, {
      redirect: "manual",
      ...init,
      headers: { ...(cookie && { cookie }), ...NAVIGATION, ...(init.headers as Record<string, string>) },
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      if (value === "" || /max-age=0/i.test(line)) jar.delete(name);
      else jar.set(name, value);
    }
    const location = response.headers.get("location");
    return { response, status: response.status, location: location === null ? null : new URL(location, APP_URL) };
  }

  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    visit(path, { method: "POST", headers: { origin: APP_URL, accept: "application/json", "sec-fetch-mode": "cors", "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  /** "Google ile devam et": Google'ın adresini döndürür. */
  async function startGoogle(options: object = {}) {
    const { response } = await post("/api/auth/sign-in/social", { provider: "google", callbackURL: "/", errorCallbackURL: "/giris", ...options });
    const { url } = (await response.clone().json()) as { url?: string };
    if (!url) throw new Error(`Google adresi alınamadı: ${response.status} ${await response.text()}`);
    return url;
  }

  /** Yanıtın kodu ve gövdesi. */
  async function ask(path: string, body: object, headers?: Record<string, string>) {
    const { status, response } = await post(path, body, headers);
    return { status, headers: response.headers, data: (await response.json()) as { code?: string; field?: string; message?: string; url?: string | null } };
  }

  return {
    jar,
    cookie: cookieHeader,
    ask,
    signUp: (email: string, password: string, more: object = {}, headers?: Record<string, string>) => ask("/api/auth/sign-up/email", { email, password, ...more }, headers),
    enter: (email: string, password: string, more: object = {}, headers?: Record<string, string>) => ask("/api/auth/sign-in/email", { email, password, ...more }, headers),
    visit,
    post,
    startGoogle,
    /** Girişin tamamı; Google'dan dönüşün yanıtı. */
    signIn: async (person: Person, options?: object) => visit(chooseAccount(await startGoogle(options), person)),
    session: async () => {
      const { response } = await visit("/api/auth/get-session");
      return (await response.json()) as { user: { id: string; name: string; email: string }; session: { createdAt: string } } | null;
    },
  };
}
