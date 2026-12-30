import type { input } from "zod";
import type { ConnectionList } from "../server/auth/connections.ts";
import { shownAccount } from "../server/auth/shown-account.ts";
import type { Account, MetaResponse, Start } from "../server/http/nutrition-api.ts";
import { PAGE } from "../server/http/pages.ts";
import type {
  createEntries,
  deleteEntry,
  listEntries,
  restoreEntry as restoreEntryService,
  updateEntry,
} from "../server/services/entries.ts";
import type { ErrorCode, Problem } from "../server/services/errors.ts";
import type { getHistory as getHistoryService } from "../server/services/history.ts";
import type { giveConsentInput } from "../server/services/consents.ts";
import type { deleteFood, restoreFood as restoreFoodService } from "../server/services/food-writes.ts";
import type { searchFoods } from "../server/services/foods.ts";
import type { updateProfile } from "../server/services/profile.ts";
import type { getSeries as getSeriesService } from "../server/services/series.ts";
import type { withSuggestion } from "../server/services/suggestion.ts";
import type { getSummary } from "../server/services/summary.ts";
import type { getTargetHistory, getTargets, setTargets } from "../server/services/targets.ts";
import type { deleteWater, logWater, restoreWater as restoreWaterService } from "../server/services/water.ts";
import { noteServedVersion } from "./version.ts";

/** Yanıt tipleri servislerden gelir, burada yeniden yazılmaz: servisteki bir alan değişirse site derlenmez. */
export type Meta = MetaResponse;
export type { Account, ConnectionList, Start };
export type Connection = ConnectionList["connections"][number];
export type Summary = Awaited<ReturnType<typeof getSummary>>;
export type NutrientSummary = Summary["nutrients"][number];
/** Gün gün değerler; adı ve birimi `nutrients`tadır, `values` onunla aynı sıradadır. */
export type Series = Awaited<ReturnType<typeof getSeriesService>>;
export type DayValue = Series["days"][number]["values"][number];
export type Nutrient = Meta["nutrients"][number];
export type Food = Awaited<ReturnType<typeof searchFoods>>["foods"][number];
export type NewEntry = Parameters<typeof createEntries>[2]["entries"][number];
export type EntryPatch = Omit<Parameters<typeof updateEntry>[2], "id">;
export type Warning = Awaited<ReturnType<typeof createEntries>>["warnings"][number];
export type Entry = Awaited<ReturnType<typeof listEntries>>["entries"][number];
export type NewDrink = NonNullable<Parameters<typeof logWater>[2]["drinks"]>[number];
/** Su yazan uçların ortak yanıtı: eklenen, silinen ve etkilenen günlerin suyu. */
export type WaterResult = Awaited<ReturnType<typeof logWater>>;
export type Drink = WaterResult["added"][number];
export type TargetList = Awaited<ReturnType<typeof getTargets>>;
/** Besin, bugünkü hedefiyle; hedefi yoksa `target` null. */
export type NutrientTarget = TargetList["targets"][number];
export type Target = NonNullable<NutrientTarget["target"]>;
export type TargetHistory = Awaited<ReturnType<typeof getTargetHistory>>;
export type NewTarget = Parameters<typeof setTargets>[2]["targets"][number];
/** Neyin değiştiği, en yenisi başta. */
export type History = Awaited<ReturnType<typeof getHistoryService>>;
export type Change = History["changes"][number];
/** Profil, eksik alanları ve ondan hesaplanan öneri. */
export type ProfileAnswer = ReturnType<typeof withSuggestion>;
export type Profile = ProfileAnswer["profile"];
export type ProfilePatch = Parameters<typeof updateProfile>[2];

/** Başarısız istek. `problems` doluysa iletiler servisindir ve olduğu gibi gösterilir. */
export class ApiError extends Error {
  /** HTTP kodu; sunucuya hiç ulaşılamadıysa 0. */
  readonly status: number;
  readonly problems: Problem[];
  /** Sunucunun verdiği ad; sitenin ayrı davrandığı hatalar bununla ayırt edilir. */
  readonly code: string | undefined;
  /** İletinin yanında duracağı kutu; yalnızca hesap uçlarında (server/auth/password.ts). */
  readonly field: string | undefined;

  constructor(status: number, message: string, { problems = [], code, field }: { problems?: Problem[]; code?: string; field?: string } = {}) {
    super(message);
    this.status = status;
    this.problems = problems;
    this.code = code;
    this.field = field;
  }
}

type ErrorBody = { code: ErrorCode; problems: Problem[] } | { code: string; message: string; field?: string };
type Request = { query?: Record<string, string>; body?: unknown; key?: string; headers?: Record<string, string>; /** Beklenecek en uzun süre. */ seconds?: number };

/** İlk açılış sayfası; rızası olmayan herkes oraya gider. */
export const START_PAGE = PAGE.start;
let onConsentRequired = () => {};
/** Rıza isteyen yanıt gelince ne yapılacağı; site açılırken bir kez söylenir. */
export const whenConsentRequired = (act: () => void) => void (onConsentRequired = act);

/** Başarısız her yanıt `ApiError` olur. */
async function send(method: string, path: string, { query, body, key, headers, seconds = 20 }: Request = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}${query ? `?${new URLSearchParams(query)}` : ""}`, {
      method,
      headers: {
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(key !== undefined && { "idempotency-key": key }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(seconds * 1000),
    });
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
  noteServedVersion(response);
  if (response.ok) return response;
  const error = (await response.json().catch(() => null)) as ErrorBody | null;
  if (error && "problems" in error) {
    throw new ApiError(response.status, error.problems.map(({ message }) => message).join("\n"), error);
  }
  if (error?.code === "consent_required") {
    // Metin, sayfa açıkken de değişmiş olabilir. Sayfa giderken "yüklenemedi" demesin diye yanıt hiç gelmez.
    onConsentRequired();
    return new Promise<never>(() => {});
  }
  throw new ApiError(response.status, error?.message ?? `Sunucu yanıt veremedi (${response.status}).`, { code: error?.code, field: error?.field });
}
const UNREACHABLE = "Sunucuya ulaşılamadı.";

/** Yanıtın gövdesi; bağlantı ortasında koparsa da başarısız istektir. */
async function bodyOf<Body>(read: () => Promise<Body>): Promise<Body> {
  try {
    return await read();
  } catch {
    throw new ApiError(0, UNREACHABLE);
  }
}

async function request<Result>(method: string, path: string, options?: Request) {
  const response = await send(method, path, options);
  return bodyOf(() => response.json() as Promise<Result>);
}

type Credentials = { email: string; password: string };
/** `signedRequest`: asistanın imzalı isteği (assistant-request.ts). Yanıttaki `url` izin ekranıdır, istek yoksa null. */
type Arrival = { url: string | null };
export const signIn = (credentials: Credentials, signedRequest?: string) =>
  request<Arrival>("POST", "/auth/sign-in/email", { body: { ...credentials, oauth_query: signedRequest } });
/** Hesabı açar ve oturumunu da başlatır. */
export const signUp = (credentials: Credentials, signedRequest?: string) =>
  request<Arrival>("POST", "/auth/sign-up/email", { body: { ...credentials, oauth_query: signedRequest } });

/** Parolasını unutana yollanan bağlantı geçerli mi, hangi hesabın. */
export const readPasswordLink = (code: string) => request<{ email: string }>("POST", "/auth/new-password/link", { body: { code } });
/** Bağlantıyı kullanır, oturumu da başlatır. `url`: oturum açılamadıysa giriş sayfası. */
export const setNewPassword = (code: string, new_password: string) => request<Arrival>("POST", "/auth/new-password", { body: { code, new_password } });

/** Kişi ilk açılışın neresinde. */
export const readStart = () => request<Start>("GET", "/start");
/** İlk açılışın bir sayfası bitti ya da geçildi; yanıt sıradakini söyler. */
export const finishStep = (step: Start["step"]) => request<Start>("POST", "/start/step", { body: { step } });
export const giveConsent = (body: input<typeof giveConsentInput>) => request<Start>("POST", "/start/consent", { body });

/** Sunucunun saati ile tarayıcınınki arasındaki fark. Kayıt sunucunun saatiyle yazılır, telefonunki yanlış olabilir. */
let clockOffset = 0;
export const serverNow = () => new Date(Date.now() + clockOffset);

export async function getMeta(): Promise<Meta> {
  const meta = await request<Meta>("GET", "/meta");
  clockOffset = Date.parse(meta.now) - Date.now();
  return meta;
}
export const getDaySummary = (date: string) => request<Summary>("GET", "/summary", { query: { period: "day", date } });
/** `date` haftanın herhangi bir günü; null ise sunucunun bugünü. */
export const getWeekSummary = (date: string | null) =>
  request<Summary>("GET", "/summary", { query: { period: "week", ...(date !== null && { date }) } });
export const getSeries = (date_from: string, date_to: string) => request<Series>("GET", "/series", { query: { date_from, date_to } });
/** Bir yanıta sığan en çok kayıt 200'dür; günün kayıt sayısı özettedir. */
export const listDay = (date: string) =>
  request<Awaited<ReturnType<typeof listEntries>>>("GET", "/entries", { query: { date_from: date, date_to: date, limit: "200" } });
export const searchLibrary = (query: string) =>
  request<Awaited<ReturnType<typeof searchFoods>>>("GET", "/foods", query.trim() === "" ? {} : { query: { query } });

/** `key` aynı gönderimin yinelenmesini ayırt eder; `useSubmit` üretir. */
export const addEntry = (entry: NewEntry, key: string) =>
  request<Awaited<ReturnType<typeof createEntries>>>("POST", "/entries", { body: { entries: [entry] }, key });
export const changeEntry = (id: number, patch: EntryPatch, key: string) =>
  request<Awaited<ReturnType<typeof updateEntry>>>("PATCH", `/entries/${id}`, { body: patch, key });
export const removeEntry = (id: number, key: string) =>
  request<Awaited<ReturnType<typeof deleteEntry>>>("DELETE", `/entries/${id}`, { key });
export const restoreEntry = (id: number, key: string) =>
  request<Awaited<ReturnType<typeof restoreEntryService>>>("POST", `/entries/${id}/restore`, { key });

export const addWater = (drink: NewDrink, key: string) =>
  request<WaterResult>("POST", "/water", { body: { drinks: [drink] }, key });
export const removeWater = (id: number, key: string) => request<Awaited<ReturnType<typeof deleteWater>>>("DELETE", `/water/${id}`, { key });
export const restoreWater = (id: number, key: string) =>
  request<Awaited<ReturnType<typeof restoreWaterService>>>("POST", `/water/${id}/restore`, { key });

/** Kütüphaneden çıkarır; ondan yapılmış kayıtlar durur. */
export const removeFood = (id: number, key: string) => request<Awaited<ReturnType<typeof deleteFood>>>("DELETE", `/foods/${id}`, { key });
export const restoreFood = (id: number, key: string) =>
  request<Awaited<ReturnType<typeof restoreFoodService>>>("POST", `/foods/${id}/restore`, { key });

export const getTargetList = () => request<TargetList>("GET", "/targets");
export const getTargetPast = (nutrientKey: string) => request<TargetHistory>("GET", `/targets/${encodeURIComponent(nutrientKey)}/history`);
/** Hepsi tek işlemle yazılır: biri geçersizse hiçbiri yazılmaz. */
export const writeTargets = (targets: NewTarget[], key: string) =>
  request<Awaited<ReturnType<typeof setTargets>>>("PUT", "/targets", { body: { targets }, key });

export const readConnections = () => request<ConnectionList>("GET", "/connections");
/** Uygulamanın eldeki bütün belirteçleri de geçmez olur. */
export const disconnect = (id: string) => request<{ disconnected: true }>("DELETE", `/connections/${encodeURIComponent(id)}`);

export const readAccount = () => request<Account>("GET", "/account");
/** `email`: kişinin gördüğü hesap; oturumdaki o değilse sunucu dokunmaz. */
export const changePassword = (email: string, body: { current_password: string; new_password: string }) =>
  request<{ changed: true }>("POST", "/auth/change-password", { body, headers: shownAccount(email) });
/** Geri alınamaz. `email`: yukarıdaki gibi. */
export const deleteAccount = (email: string, password: string) =>
  request<{ deleted: true }>("DELETE", "/account", { body: { password }, headers: shownAccount(email) });
/** Bütün veri tek dosyada; adını (tarihli) sunucu verir. Dolu bir hesapta dosyanın hazırlanması uzun sürer. */
export async function readExport(): Promise<File> {
  const response = await send("GET", "/export", { seconds: 120 });
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "pixbowl.json";
  return new File([await bodyOf(() => response.blob())], name, { type: "application/json" });
}
export const readProfile = () => request<ProfileAnswer>("GET", "/profile");
/** Yalnızca verilen alanlar değişir; `null` alanı boşaltır. Yanıt yenilenmiş öneriyi de taşır. */
export const changeProfile = (patch: ProfilePatch, key: string) => request<ProfileAnswer>("PATCH", "/profile", { body: patch, key });

/** Sonraki sayfa: `before`, önceki yanıtın `next_before_id`'si. En çok 200 satır istenebilir. */
export const getChanges = (limit: number, before?: number) =>
  request<History>("GET", "/changes", { query: { limit: String(limit), ...(before !== undefined && { before_id: String(before) }) } });
