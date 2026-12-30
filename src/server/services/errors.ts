/** invalid_input: girdi düzeltilmeli. not_found: kayıt yok. conflict: kaydın şu anki haliyle çelişiyor. */
export type ErrorCode = "invalid_input" | "not_found" | "conflict";

export type Problem = {
  /** Toplu çağrıda kaydın sırası, 1'den başlar. Tek kayıtlık işlemde null. */
  position: number | null;
  /** Girdideki alan, iç içeyse noktayla: "nutrients.iron" */
  field: string;
  /** Gelen değer; alan hiç yoksa null. */
  received: unknown;
  /** Ne beklendiği, alan adının ardından okunacak biçimde: "pozitif sayı olmalı" */
  expected: string;
  /** Hepsi bir cümlede: "2. kayıt: grams pozitif sayı olmalı, gelen: -5" */
  message: string;
};

export const positionPrefix = (position: number | null) => (position === null ? "" : `${position}. kayıt: `);

export function problem(input: {
  position?: number | null;
  field: string;
  received: unknown;
  expected: string;
}): Problem {
  const { position = null, field, received, expected } = input;
  return {
    position,
    field,
    received: received ?? null,
    expected,
    message: `${positionPrefix(position)}${field} ${expected}, gelen: ${describe(received)}`,
  };
}

function describe(value: unknown): string {
  if (value === undefined) return "yok";
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

/** Servislerin bilerek verdiği tek hata tipi. MCP ve HTTP katmanları `code` ve `problems`'i taşır. */
export class ServiceError extends Error {
  readonly code: ErrorCode;
  readonly problems: Problem[];

  constructor(code: ErrorCode, problems: Problem[]) {
    super(problems.map((item) => item.message).join("\n"));
    this.name = "ServiceError";
    this.code = code;
    this.problems = problems;
  }
}

export type WarningCode = "duplicate_food" | "unusual_amount" | "high_energy" | "future_day" | "old_day" | "nutrients_unchanged";

/** Yazılan ama göz atılması gereken değer. Hatadan farkı: işlem yapılmıştır. */
export type Warning = {
  code: WarningCode;
  /** Toplu çağrıda kaydın sırası, 1'den başlar. Tek kayıtlık işlemde null. */
  position: number | null;
  field: string;
  received: unknown;
  message: string;
};

export const notFound = (what: string, field: string, received: unknown, position: number | null = null) =>
  new ServiceError("not_found", [problem({ position, field, received, expected: `var olan bir ${what} olmalı` })]);

/** Listenin her satırını dener ve hatalarını birlikte verir: asistan hepsini tek seferde düzeltebilsin. */
export function collectFailures<Item, Result>(items: Item[], run: (item: Item, index: number) => Result): Result[] {
  const failures: ServiceError[] = [];
  const results = items.flatMap((item, index) => {
    try {
      return [run(item, index)];
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
      failures.push(error);
      return [];
    }
  });
  const [first] = failures;
  if (!first) return results;
  const isMixed = failures.some(({ code }) => code !== first.code);
  throw new ServiceError(isMixed ? "invalid_input" : first.code, failures.flatMap(({ problems }) => problems));
}
