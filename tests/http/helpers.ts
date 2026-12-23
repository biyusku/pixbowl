import { OWNER_ID } from "../../src/server/auth/auth.ts";
import type { UserDb } from "../../src/server/db/user.ts";
import { APP_URL, startApp, type TestApp } from "../helpers.ts";

type Request = { body?: unknown; key?: string; headers?: Record<string, string> };

/** Sitenin kendisi gibi: oturum çereziyle, kendi kökeninden. */
export async function startSite(existing?: TestApp, userId = OWNER_ID) {
  const app = existing ?? (await startApp());
  const cookie = await app.signIn(userId);
  const call = async (method: string, path: string, { body, key, headers }: Request = {}) => {
    const response = await app.fetch(path, {
      method,
      headers: {
        cookie,
        ...(method !== "GET" && { origin: APP_URL }),
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(key !== undefined && { "idempotency-key": key }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, data: (await response.json()) as any };
  };
  return { app, me: { db: app.db, userId } satisfies UserDb, cookie, call };
}
