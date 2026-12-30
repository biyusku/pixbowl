import { type Context, Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import type { Auth } from "../auth/auth.ts";
import { disconnect, listConnections } from "../auth/connections.ts";
import type { Attempts } from "../auth/attempts.ts";
import { deleteAccount } from "../auth/delete-account.ts";
import { isOwnPassword } from "../auth/own-password.ts";
import { cleanPassword, TooBusy } from "../auth/password.ts";
import { isShown } from "../auth/shown-account.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import type { UserDb } from "../db/user.ts";
import { type ConsentState, consentState, giveConsent } from "../services/consents.ts";
import { createEntries, deleteEntry, listEntries, listEntriesInput, restoreEntry, updateEntry } from "../services/entries.ts";
import { type ErrorCode, problem, ServiceError } from "../services/errors.ts";
import { deleteFood, restoreFood } from "../services/food-writes.ts";
import { searchFoods, searchFoodsInput } from "../services/foods.ts";
import { getHistory, getHistoryInput } from "../services/history.ts";
import { parseInput, strictObject } from "../services/input.ts";
import { getMeta } from "../services/meta.ts";
import { finishStep, type FirstRunStep, firstRunStep } from "../services/first-run.ts";
import { getProfile, type Profile, updateProfile } from "../services/profile.ts";
import { getSeries, getSeriesInput } from "../services/series.ts";
import { withSuggestion } from "../services/suggestion.ts";
import { getSummary, getSummaryInput } from "../services/summary.ts";
import { getTargetHistory, getTargets, getTargetsInput, setTargets } from "../services/targets.ts";
import { deleteWater, logWater, restoreWater } from "../services/water.ts";
import { clientRequestId, type WriteContext } from "../services/write.ts";
import { unexpectedError } from "../unexpected-error.ts";
import { createDownloads } from "./downloads.ts";
import { createLimiter, LIMITS, networkOf, tooManyAttempts, tooManyRequests } from "./limits.ts";
import { ACCOUNT_CHANGED, PASSWORD_MISSING, WRONG_PASSWORD } from "./password-endpoints.ts";
import { queryReader } from "./query.ts";
import { SITE_VERSION_HEADER } from "./site.ts";

const STATUS = { invalid_input: 400, not_found: 404, conflict: 409 } as const satisfies Record<ErrorCode, number>;
/** Adresteki satır numarası. Sayı değilse olduğu gibi gider, servis reddeder. */
const rowId = (c: Context) => {
  const id = c.req.param("id") ?? "";
  return (/^\d+$/.test(id) ? Number(id) : id) as number;
};

/** Tipi yalnızca servisin beklediğidir; gövdenin gerçekten öyle olduğunu servis denetler. */
async function readBody<Input>(c: Context): Promise<Input> {
  try {
    return (await c.req.json()) as Input;
  } catch {
    const expected = "geçerli JSON olmalı";
    throw new ServiceError("invalid_input", [problem({ field: "girdi", received: undefined, expected })]);
  }
}

/** Siteden yazan her zaman kullanıcının kendisidir, istekten alınmaz. Tekrar güvenliği için istek kimliği zorunludur. */
function writeContext(c: Context): WriteContext {
  const client_request_id = c.req.header("idempotency-key");
  return { actor: "manual", ...parseInput(strictObject({ client_request_id: clientRequestId }), { client_request_id }) };
}

export type Account = { email: string };

/** Siteyi açan kişinin nerede kaldığı. */
export type Start = { consent: ConsentState; step: FirstRunStep };

/** Kaydın zamanı tarayıcının saatinden değil sunucununkinden çıksın diye sunucunun şu anı da gider. */
async function readMeta(user: UserDb) {
  const now = new Date();
  return { ...(await getMeta(user, now)), now: now.toISOString() };
}
export type MetaResponse = Awaited<ReturnType<typeof readMeta>>;

/**
 * Bütün yanıtlar buradan çıkar: `c.json` beklenmemiş bir Promise'i `{}` diye yazar ve bunu derleyici görmez,
 * bu fonksiyon ise yalnızca Promise alır ve bekler.
 */
const send = async (c: Context, result: Promise<object>) => c.json(await result);
const suggested = async (profile: Promise<Profile>) => withSuggestion(await profile);

/** Rızası olmayanın aldığı yanıt; site bunu görünce rıza sayfasına gider. */
export const CONSENT_REQUIRED = "consent_required";

const READS = new Set(["GET", "HEAD"]);

/**
 * Sitenin uçları. Her uç bir servisin üstünde ince bir katmandır ve yanıtını olduğu gibi döndürür; girdiyi servis
 * denetler. Oturum ve köken denetiminin yapıldığı tek yer burasıdır: yeni uç `api`'ye eklenir.
 */
type Deps = {
  auth: Auth;
  config: Config;
  db: Db;
  attempts: Attempts;
  /** Sunulan sitenin sürümü. Açık duran site, eskidiğini her yanıttan anlar. */
  siteVersion?: string;
};

export function createNutritionApi({ auth, config, db, attempts, siteVersion }: Deps) {
  const limit = createLimiter(LIMITS.api);
  const api = new Hono<{ Variables: { user: UserDb; account: Account } }>();

  api.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (siteVersion) c.header(SITE_VERSION_HEADER, siteVersion);
    const { headers, response: session } = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    if (!session) return c.json({ code: "unauthorized", message: "Oturum açılmalı." }, 401);
    // Oturumun süresi burada uzarsa tarayıcıdaki çerez de uzamalı, yoksa site her gün açılsa da düşer.
    for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });

    // Oturum çerezle taşınır. Tarayıcı GET dışındaki her isteğe Origin koyar; Better Auth'un köken
    // denetimi yalnızca kendi uçlarını kapsar, Hono'nunki de JSON gövdeli isteğe bakmaz.
    if (!READS.has(c.req.method) && c.req.header("origin") !== config.appUrl) {
      return c.json({ code: "forbidden_origin", message: "İstek bu siteden gelmeli." }, 403);
    }
    const wait = limit(session.user.id);
    if (wait > 0) return tooManyRequests(c, wait);
    // Kullanıcı yalnızca oturumdan gelir; hiçbir uç onu girdi olarak almaz.
    c.set("user", { db, userId: session.user.id });
    c.set("account", { email: session.user.email });
    await next();
  });

  /*
   * Rızadan önce de açık olanlar: rızanın kendisi, hesabın e-postası, asistan bağlantısı, veriyi indirmek ve hesabı
   * silmek (çıkış kimlik kütüphanesinin ucudur). Kişisel veri veren ya da yazan uç buraya değil, aşağıdaki denetimin altına eklenir.
   */
  const readStart = async (user: UserDb): Promise<Start> => ({ consent: await consentState(user), step: await firstRunStep(user) });
  api.get("/start", (c) => send(c, readStart(c.var.user)));
  api.post("/start/consent", async (c) => {
    await giveConsent(c.var.user, await readBody(c));
    return send(c, readStart(c.var.user));
  });

  api.get("/account", (c) => c.json(c.var.account));
  api.delete("/account", async (c) => {
    const { email } = c.var.account;
    // Kişi başka sekmede başka bir hesaba geçmiş olabilir: yalnızca pencerede yazan hesap silinir.
    if (!isShown(c.req.raw.headers, email)) return c.json(ACCOUNT_CHANGED, 409);
    // Açık unutulmuş bir telefonu eline alan geri alınamayacak bir iş yapamasın diye parola her zaman sorulur.
    const { password: given, ...others } = (await readBody<{ password?: unknown } | null>(c)) ?? {};
    if (Object.keys(others).length > 0) return c.json({ code: "invalid_request", message: "Yalnızca parola beklenir." }, 400);
    const password = cleanPassword(given);
    if (password === "") return c.json(PASSWORD_MISSING, 400);
    const network = networkOf(c);
    const wait = attempts.count(email, network);
    if (wait > 0) return tooManyAttempts(c, wait);
    if (!(await isOwnPassword(auth, c.var.user, password))) return c.json(WRONG_PASSWORD, 403);
    attempts.clear(email, network);
    await deleteAccount(c.var.user);
    const { name, attributes } = (await auth.$context).authCookies.sessionToken;
    deleteCookie(c, name, { path: attributes.path ?? "/", secure: attributes.secure ?? false });
    return c.json({ deleted: true });
  });

  // Bağlantıyı kesmek de rıza istemez: metin değişince yeniden izin vermek istemeyen kişi asistanını ayırabilmeli.
  api.get("/connections", (c) => send(c, listConnections(c.var.user)));
  api.delete("/connections/:id", (c) => send(c, disconnect(c.var.user, c.req.param("id"))));

  const download = createDownloads();
  api.get("/export", (c) => download(c, c.var.user));

  api.use(async (c, next) => {
    if ((await consentState(c.var.user)) === "given") return next();
    return c.json({ code: CONSENT_REQUIRED, message: "Önce verinin işlenmesine izin vermelisin." }, 403);
  });

  api.get("/meta", (c) => send(c, readMeta(c.var.user)));

  const summaryQuery = queryReader(getSummaryInput);
  api.get("/summary", (c) => send(c, getSummary(c.var.user, summaryQuery(c))));
  const seriesQuery = queryReader(getSeriesInput);
  api.get("/series", (c) => send(c, getSeries(c.var.user, seriesQuery(c))));

  const entriesQuery = queryReader(listEntriesInput);
  api.get("/entries", (c) => send(c, listEntries(c.var.user, entriesQuery(c))));
  api.post("/entries", async (c) => send(c, createEntries(c.var.user, writeContext(c), await readBody(c))));
  api.patch("/entries/:id", async (c) => {
    const patch = await readBody<object>(c);
    return send(c, updateEntry(c.var.user, writeContext(c), { ...patch, id: rowId(c) }));
  });
  api.delete("/entries/:id", (c) => send(c, deleteEntry(c.var.user, writeContext(c), { id: rowId(c) })));
  api.post("/entries/:id/restore", (c) =>
    send(c, restoreEntry(c.var.user, writeContext(c), { id: rowId(c) })),
  );

  api.post("/water", async (c) => send(c, logWater(c.var.user, writeContext(c), await readBody(c))));
  api.delete("/water/:id", (c) => send(c, deleteWater(c.var.user, writeContext(c), { id: rowId(c) })));
  api.post("/water/:id/restore", (c) => send(c, restoreWater(c.var.user, writeContext(c), { id: rowId(c) })));

  const foodsQuery = queryReader(searchFoodsInput);
  api.get("/foods", (c) => send(c, searchFoods(c.var.user, foodsQuery(c))));
  api.delete("/foods/:id", (c) => send(c, deleteFood(c.var.user, writeContext(c), { id: rowId(c) })));
  api.post("/foods/:id/restore", (c) => send(c, restoreFood(c.var.user, writeContext(c), { id: rowId(c) })));

  const targetsQuery = queryReader(getTargetsInput);
  api.get("/targets", (c) => send(c, getTargets(c.var.user, targetsQuery(c))));
  api.put("/targets", async (c) => send(c, setTargets(c.var.user, writeContext(c), await readBody(c))));
  api.get("/targets/:nutrient_key/history", (c) =>
    send(c, getTargetHistory(c.var.user, { nutrient_key: c.req.param("nutrient_key") })),
  );

  api.post("/start/step", async (c) => {
    await finishStep(c.var.user, await readBody(c));
    return send(c, readStart(c.var.user));
  });

  api.get("/profile", (c) => send(c, suggested(getProfile(c.var.user))));
  api.patch("/profile", async (c) => send(c, suggested(updateProfile(c.var.user, writeContext(c), await readBody(c)))));

  const changesQuery = queryReader(getHistoryInput);
  api.get("/changes", (c) => send(c, getHistory(c.var.user, changesQuery(c))));

  api.all("*", (c) => c.json({ code: "not_found", message: "Böyle bir uç yok." }, 404));
  api.onError((error, c: Context) => {
    if (error instanceof ServiceError) return c.json({ code: error.code, problems: error.problems }, STATUS[error.code]);
    if (error instanceof TooBusy) return c.json(error.body, 503);
    return c.json(unexpectedError("http_error", { method: c.req.method, path: c.req.path }, error), 500);
  });
  return api;
}
