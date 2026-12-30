import { eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import type { Attempts } from "../auth/attempts.ts";
import type { Auth } from "../auth/auth.ts";
import { readPasswordCode, setNewPassword } from "../auth/new-password.ts";
import { cleanEmail, cleanPassword, EMAIL_INVALID, type FieldProblem, isEmail, passwordProblem, TooBusy } from "../auth/password.ts";
import { isShown } from "../auth/shown-account.ts";
import type { Config } from "../config.ts";
import { user } from "../db/auth-schema.ts";
import type { Db } from "../db/client.ts";
import { createLimiter, LIMITS, networkOf, tooManyAttempts, tooManyRequests } from "./limits.ts";
import { PAGE } from "./pages.ts";

type Deps = { auth: Auth; config: Config; db: Db; attempts: Attempts };

const refuseField = (c: Context, problem: FieldProblem, status: 400 | 401 | 403 | 409 = 400) => c.json(problem, status);

/** Hesabın olmadığını da parolanın yanlış olduğunu da aynı yanıt söyler. */
const wrongSignIn = (c: Context) => c.json({ code: "wrong_credentials", message: "E-posta ya da parola yanlış." }, 401);
const EMAIL_TAKEN: FieldProblem = { code: "email_taken", field: "email", message: "Bu e-postayla bir hesap var." };
export const WRONG_PASSWORD: FieldProblem = { code: "wrong_password", field: "password", message: "Parola yanlış." };
export const PASSWORD_MISSING: FieldProblem = { code: "password_missing", field: "password", message: "Parolanı yaz." };
const LINK_INVALID = { code: "link_invalid", message: "Bu bağlantı artık geçmiyor: kullanılmış, süresi dolmuş ya da yerine yenisi yollanmış." };
export const ACCOUNT_CHANGED = { code: "account_changed", message: "Artık başka bir hesaptasın. Hiçbir şey değişmedi; sayfayı yenile." };

/**
 * E-posta ve parolayla giriş. Hesabı açan, parolayı saklayan ve oturumu veren kimlik kütüphanesidir; burada ondan önce
 * sınırlar ve parola kuralları denetlenir, kütüphaneye yalnızca beklenen alanlar geçer, yanıtından da yalnızca nereye
 * gidileceği (`url`) döner: kütüphaneninki oturum anahtarını gövdede de verir.
 */
export function addPasswordEndpoints(endpoints: Hono, { auth, config, db, attempts }: Deps) {
  const signUps = createLimiter(LIMITS.signUp);

  /** Gövde; istek başka siteden geldiyse ya da JSON değilse yanıtın kendisi. */
  async function readBody(c: Context): Promise<Record<string, unknown> | Response> {
    // Kütüphane de bakar ama ondan önce sayılan denemeyi başka bir site ziyaretçisine yaptıramasın.
    if (c.req.header("origin") !== config.appUrl) return c.json({ code: "forbidden_origin", message: "İstek bu siteden gelmeli." }, 403);
    const body: unknown = await c.req.json().catch(() => null);
    if (typeof body !== "object" || body === null || Array.isArray(body)) return c.json({ code: "invalid_request", message: "İstek okunamadı." }, 400);
    return body as Record<string, unknown>;
  }

  /** Kütüphanenin ucu (söylenmezse aynı adresteki), yalnızca verilen alanlarla. Çerezleri yanıta geçer. */
  async function ask(c: Context, body: Record<string, unknown>, path = c.req.path) {
    const headers = new Headers(c.req.raw.headers);
    headers.delete("content-length");
    headers.set("content-type", "application/json");
    const response = await auth.handler(new Request(new URL(path, c.req.raw.url), { method: "POST", headers, body: JSON.stringify(body) }));
    if (response.ok) for (const cookie of response.headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
    const answer = (await response.json().catch(() => ({}))) as { url?: string; code?: string; error?: string; message?: string };
    return { ok: response.ok, status: response.status, ...answer };
  }
  type Answer = Awaited<ReturnType<typeof ask>>;

  /** `url`: asistanın isteğiyle gelenin döneceği onay sayfası. */
  const done = (c: Context, { url }: Answer) => c.json({ url: url ?? null });
  const failed = (c: Context, { status, code, error, message }: Answer) => {
    if (code === "busy") return c.json({ code, message: message ?? "" }, 503);
    if (error === "invalid_signature") return c.json({ code: "request_expired", message: "Bağlantı isteğinin süresi dolmuş. AI asistanından yeniden bağlan." }, 400);
    return c.json({ code: "failed", message: "Tamamlanamadı. Yeniden dene." }, status < 500 ? 400 : 500);
  };

  endpoints.post("/api/auth/sign-in/email", async (c) => {
    const body = await readBody(c);
    if (body instanceof Response) return body;
    const [email, password] = [cleanEmail(body.email), cleanPassword(body.password)];
    if (!isEmail(email)) return refuseField(c, EMAIL_INVALID);
    if (password === "") return refuseField(c, PASSWORD_MISSING);
    const network = networkOf(c);
    const wait = attempts.count(email, network);
    if (wait > 0) return tooManyAttempts(c, wait);
    const answer = await ask(c, { email, password, oauth_query: body.oauth_query });
    if (answer.status === 401) return wrongSignIn(c);
    if (!answer.ok) return failed(c, answer);
    attempts.clear(email, network);
    return done(c, answer);
  });

  endpoints.post("/api/auth/sign-up/email", async (c) => {
    const body = await readBody(c);
    if (body instanceof Response) return body;
    const [email, password] = [cleanEmail(body.email), cleanPassword(body.password)];
    const problem = isEmail(email) ? passwordProblem(password, email) : EMAIL_INVALID;
    if (problem) return refuseField(c, problem);
    const wait = signUps(networkOf(c));
    if (wait > 0) return tooManyRequests(c, wait);
    const answer = await ask(c, { name: "", email, password, oauth_query: body.oauth_query });
    if (answer.ok) return done(c, answer);
    // Aynı anda gelen iki istekten ikincisi veritabanının teklik kuralına takılır; kütüphane onu genel hata sayar.
    const taken = answer.status === 422 && (await db.$count(user, eq(user.email, email))) > 0;
    return taken ? refuseField(c, EMAIL_TAKEN, 409) : failed(c, answer);
  });

  /** Öteki cihazlar kapanır, bu tarayıcı yeni bir oturumla devam eder. Asistanın bağlantısı oturuma değil izne bağlıdır, sürer. */
  endpoints.post("/api/auth/change-password", async (c) => {
    const body = await readBody(c);
    if (body instanceof Response) return body;
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ code: "unauthorized", message: "Oturum açılmalı." }, 401);
    const { email } = session.user;
    if (!isShown(c.req.raw.headers, email)) return c.json(ACCOUNT_CHANGED, 409);
    const [currentPassword, newPassword] = [cleanPassword(body.current_password), cleanPassword(body.new_password)];
    if (currentPassword === "") return refuseField(c, { ...PASSWORD_MISSING, message: "Şimdiki parolanı yaz." });
    const problem = passwordProblem(newPassword, email, "new_password");
    if (problem) return refuseField(c, problem);
    const network = networkOf(c);
    const wait = attempts.count(email, network);
    if (wait > 0) return tooManyAttempts(c, wait);
    const answer = await ask(c, { currentPassword, newPassword, revokeOtherSessions: true });
    if (answer.code === "INVALID_PASSWORD") return refuseField(c, WRONG_PASSWORD, 403);
    if (!answer.ok) return failed(c, answer);
    attempts.clear(email, network);
    return c.json({ changed: true });
  });

  const codeOf = ({ code }: Record<string, unknown>) => (typeof code === "string" ? code : "");

  /** Bağlantıyı açan kişi parola yazmadan önce bağlantının geçtiğini ve hangi hesabın olduğunu görür. */
  endpoints.post("/api/auth/new-password/link", async (c) => {
    const body = await readBody(c);
    if (body instanceof Response) return body;
    const owner = await readPasswordCode(db, codeOf(body));
    return owner ? c.json({ email: owner.email }) : c.json(LINK_INVALID, 400);
  });

  /** Parolasını unutanın yeni parolası. Kod ancak parola kabul edilince kullanılmış olur. */
  endpoints.post("/api/auth/new-password", async (c) => {
    const body = await readBody(c);
    if (body instanceof Response) return body;
    const code = codeOf(body);
    const owner = await readPasswordCode(db, code);
    if (!owner) return c.json(LINK_INVALID, 400);
    const { userId, email } = owner;
    const password = cleanPassword(body.new_password);
    const problem = passwordProblem(password, email, "new_password");
    if (problem) return refuseField(c, problem);
    let hash: string;
    try {
      hash = await (await auth.$context).password.hash(password);
    } catch (error) {
      if (error instanceof TooBusy) return c.json({ code: "busy", message: error.message }, 503);
      throw error;
    }
    if (!(await setNewPassword(db, { userId, code, hash }))) return c.json(LINK_INVALID, 400);
    attempts.clear(email, networkOf(c));
    const answer = await ask(c, { email, password }, "/api/auth/sign-in/email");
    // Parola değişti; oturum o an açılamadıysa kişi yenisiyle kendisi girer.
    return c.json({ url: answer.ok ? null : PAGE.signIn });
  });
}
