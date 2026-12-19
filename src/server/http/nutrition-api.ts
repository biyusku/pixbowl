import { type Context, Hono } from "hono";
import type { Auth } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { createEntries, deleteEntry, listEntries, restoreEntry, updateEntry } from "../services/entries.ts";
import { type ErrorCode, problem, ServiceError } from "../services/errors.ts";
import { searchFoods } from "../services/foods.ts";
import { parseInput, strictObject } from "../services/input.ts";
import { getMeta } from "../services/meta.ts";
import { getSummary } from "../services/summary.ts";
import { clientRequestId, type WriteContext } from "../services/write.ts";
import { unexpectedError } from "../unexpected-error.ts";

const STATUS = { invalid_input: 400, not_found: 404, conflict: 409 } as const satisfies Record<ErrorCode, number>;
/** Adreste her değer metindir; sayı olması gerekenler çevrilir, sayı olmayan olduğu gibi servise gider. */
const toNumber = (text: string) => (/^\d+$/.test(text) ? Number(text) : text) as number;

function fromQuery(c: Context) {
  const { limit, offset, ...rest } = c.req.query();
  return { ...rest, ...(limit && { limit: toNumber(limit) }), ...(offset && { offset: toNumber(offset) }) };
}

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

/** Kaydın zamanı tarayıcının saatinden değil sunucununkinden çıksın diye sunucunun şu anı da gider. */
function readMeta(db: Db) {
  const now = new Date();
  return { ...getMeta(db, now), now: now.toISOString() };
}
export type MetaResponse = ReturnType<typeof readMeta>;

const READS = new Set(["GET", "HEAD"]);

/**
 * Sitenin uçları. Her uç tek bir servisi çağırır ve yanıtını olduğu gibi döndürür; girdiyi servis
 * denetler. Oturum ve köken denetiminin yapıldığı tek yer burasıdır: yeni uç `api`'ye eklenir.
 */
export function createNutritionApi({ auth, config, db }: { auth: Auth; config: Config; db: Db }) {
  const api = new Hono();

  api.use(async (c, next) => {
    c.header("Cache-Control", "no-store");
    const { headers, response: session } = await auth.api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
    if (!session) return c.json({ code: "unauthorized", message: "Oturum açılmalı." }, 401);
    // Oturumun süresi burada uzarsa tarayıcıdaki çerez de uzamalı, yoksa site her gün açılsa da düşer.
    for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });

    // Oturum çerezle taşınır. Tarayıcı GET dışındaki her isteğe Origin koyar; Better Auth'un köken
    // denetimi yalnızca kendi uçlarını kapsar, Hono'nunki de JSON gövdeli isteğe bakmaz.
    if (!READS.has(c.req.method) && c.req.header("origin") !== config.appUrl) {
      return c.json({ code: "forbidden_origin", message: "İstek bu siteden gelmeli." }, 403);
    }
    await next();
  });

  api.get("/meta", (c) => c.json(readMeta(db)));

  api.get("/summary", (c) => c.json(getSummary(db, c.req.query())));

  api.get("/entries", (c) => c.json(listEntries(db, fromQuery(c))));
  api.post("/entries", async (c) => c.json(createEntries(db, writeContext(c), await readBody(c))));
  api.patch("/entries/:id", async (c) => {
    const patch = await readBody<object>(c);
    return c.json(updateEntry(db, writeContext(c), { ...patch, id: toNumber(c.req.param("id")) }));
  });
  api.delete("/entries/:id", (c) => c.json(deleteEntry(db, writeContext(c), { id: toNumber(c.req.param("id")) })));
  api.post("/entries/:id/restore", (c) =>
    c.json(restoreEntry(db, writeContext(c), { id: toNumber(c.req.param("id")) })),
  );
  api.get("/foods", (c) => c.json(searchFoods(db, fromQuery(c))));

  api.all("*", (c) => c.json({ code: "not_found", message: "Böyle bir uç yok." }, 404));
  api.onError((error, c: Context) => {
    if (error instanceof ServiceError) return c.json({ code: error.code, problems: error.problems }, STATUS[error.code]);
    return c.json(unexpectedError("http_error", { method: c.req.method, path: c.req.path }, error), 500);
  });
  return api;
}
