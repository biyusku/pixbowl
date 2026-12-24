/** Kimlik kütüphanesinin yalnızca kullanılan uçları açıktır; liste kütüphanenin kendisinden çıkar, yeni uç da denenir. */
import { expect, test, vi } from "vitest";
import { APP_URL, startApp } from "../helpers.ts";

test("oturumu açık kişi bile listede olmayan hiçbir uca ulaşamaz", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const app = await startApp();
  const cookie = await app.signIn();
  const paths = Object.values(app.auth.api as Record<string, { path?: string; options?: { method?: string | string[] } }>).flatMap(
    ({ path, options }) => (path ? [options?.method ?? "GET"].flat().map((method) => ({ method, path: path.replaceAll(/:\w+/g, "google") })) : []),
  );
  expect(paths.length).toBeGreaterThan(50);
  const open = new Set<string>();
  for (const { method, path } of paths) {
    const response = await app.fetch(`/api/auth${path}`, { method, headers: { cookie, origin: APP_URL, "x-real-ip": path } });
    if (response.status !== 404) open.add(path);
  }
  expect([...open].sort()).toEqual([
    "/callback/google",
    "/change-password",
    "/get-session",
    "/jwks",
    "/oauth2/authorize",
    "/oauth2/consent",
    "/oauth2/introspect",
    "/oauth2/revoke",
    "/oauth2/token",
    "/sign-in/email",
    "/sign-in/social",
    "/sign-out",
    "/sign-up/email",
  ]);
  vi.restoreAllMocks();
});
