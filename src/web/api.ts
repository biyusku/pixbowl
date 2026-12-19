import type { MetaResponse } from "../server/http/nutrition-api.ts";
import type { ErrorCode, Problem } from "../server/services/errors.ts";

/** Yanıt tipleri servislerden gelir, burada yeniden yazılmaz: servisteki bir alan değişirse site derlenmez. */
export type Meta = MetaResponse;

/** Başarısız istek. `problems` doluysa iletiler servisindir ve olduğu gibi gösterilir. */
export class ApiError extends Error {
  /** HTTP kodu; sunucuya hiç ulaşılamadıysa 0. */
  readonly status: number;
  readonly problems: Problem[];

  constructor(status: number, message: string, problems: Problem[] = []) {
    super(message);
    this.status = status;
    this.problems = problems;
  }
}

type ErrorBody = { code: ErrorCode; problems: Problem[] } | { code: string; message: string };
type Request = { query?: Record<string, string>; body?: unknown; key?: string };

async function request<Result>(method: string, path: string, { query, body, key }: Request = {}): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(`/api${path}${query ? `?${new URLSearchParams(query)}` : ""}`, {
      method,
      headers: {
        ...(body !== undefined && { "content-type": "application/json" }),
        ...(key !== undefined && { "idempotency-key": key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(0, "Sunucuya ulaşılamadı.");
  }
  if (response.ok) return (await response.json()) as Result;
  const error = (await response.json().catch(() => null)) as ErrorBody | null;
  if (error && "problems" in error) {
    throw new ApiError(response.status, error.problems.map(({ message }) => message).join("\n"), error.problems);
  }
  throw new ApiError(response.status, error?.message ?? `Sunucu yanıt veremedi (${response.status}).`);
}

export const getMeta = () => request<Meta>("GET", "/meta");
