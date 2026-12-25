import * as z from "zod";
import { type Problem, problem, ServiceError } from "./errors.ts";

/**
 * Bilinmeyen alanı sessizce atmak yerine reddeder: yanlış yazılmış bir alan adı veri kaybıdır.
 * Servis şemalarındaki hata metinleri alan adının ardından okunacak biçimde yazılır.
 */
export function strictObject<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.strictObject(shape, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `bilinmeyen alan; geçerli alanlar: ${Object.keys(shape).join(", ")}`
        : "nesne olmalı",
  });
}

/** Hiçbir besinin ve gramın gerçekte ulaşmayacağı sınır. Anlamsız büyük bir sayı özetleri bozmasın diye vardır. */
export const MAX_AMOUNT = 1_000_000;
export const tooLarge = `en fazla ${MAX_AMOUNT} olmalı`;

export const positiveNumber = z.number("pozitif sayı olmalı").positive("pozitif sayı olmalı").max(MAX_AMOUNT, tooLarge);

/** Kabul edilen ilk ve son gün. Dışındaki bir tarih ("2206", "0026") yazım hatasıdır. */
export const FIRST_DAY = "2000-01-01";
const LAST_DAY = "2099-12-31";
export const isoDate = z.iso
  .date("YYYY-AA-GG biçiminde gerçek bir tarih olmalı")
  .refine((day) => day >= FIRST_DAY && day <= LAST_DAY, `${FIRST_DAY} ile ${LAST_DAY} arasında bir tarih olmalı`);
/** `date_from` ve `date_to` alan girdilerde ters aralığın hatası. */
export const notBefore = { path: ["date_to"], message: "date_from ile aynı ya da sonraki bir gün olmalı" };
/** Saat dilimi farkı yazılmış zaman. İkincisi saniyesi yazılmamış halidir; duyurulan şemada ikisi tek biçimdir. */
export const zonedTime = [
  z.iso.datetime({ offset: true }),
  z.iso.datetime({ offset: true, precision: -1 }).meta({ format: "date-time" }),
] as const;
export const requiredText = (max: number) => {
  const message = `1 ile ${max} karakter arasında metin olmalı`;
  // Postgres sıfır karakterini metinde saklayamaz; burada takılmazsa beklenmeyen hata olurdu.
  return z.string(message).trim().min(1, message).max(max, message).refine((text) => !text.includes("\0"), message);
};
export const oneOf = <const Values extends readonly [string, ...string[]]>(values: Values) =>
  z.enum(values, `şunlardan biri olmalı: ${values.join(", ")}`);

/** Kayıtta ve yiyecekte ortak `source` alanının anlamı. */
export const sourceMeaning =
  "Değerlerin kaynağı. weighed: tartıldı, label: etiketten, database: besin veritabanından (USDA, TürKomp), " +
  "photo_estimate: fotoğraftan tahmin, general_estimate: genel bilgiden tahmin";

export const rowId = z.int("pozitif tam sayı olmalı").positive("pozitif tam sayı olmalı");

/** Boş gönderilen bir güncelleme, çoğunlukla yanlış yere yazılmış bir alandır. */
export const notEmpty = (value: object) => Object.values(value).some((item) => item !== undefined);

export const numberBetween = (min: number, max: number) => {
  const message = `${min} ile ${max} arasında sayı olmalı`;
  return z.number(message).min(min, message).max(max, message);
};
export const pageLimit = z
  .int("1 ile 200 arasında tam sayı olmalı")
  .min(1, "1 ile 200 arasında tam sayı olmalı")
  .max(200, "1 ile 200 arasında tam sayı olmalı")
  .default(50);

export const pageOffset = z.int("sıfır ya da pozitif tam sayı olmalı").min(0, "sıfır ya da pozitif tam sayı olmalı").default(0);

/** Girdiyi doğrular. Toplu çağrıda (`entries.1.grams`) hata, alanı kaydın sırasıyla birlikte taşır. */
export function parseInput<Schema extends z.ZodType>(schema: Schema, input: unknown): z.output<Schema> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const toProblem = (path: PropertyKey[], expected: string): Problem => {
    const received = path.reduce<unknown>((value, key) => (value as Record<PropertyKey, unknown> | null)?.[key], input);
    // Listenin elemanı kaydın kendisiyse sorun onundur; metin listesinde (eş adlar) alan "aliases.0" diye söylenir.
    const inList = typeof path[1] === "number" && (path.length > 2 || (typeof received === "object" && received !== null));
    return problem({
      position: inList ? (path[1] as number) + 1 : null,
      field: (inList ? path.slice(2) : path).join(".") || "girdi",
      received,
      expected,
    });
  };
  const problems = result.error.issues.flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map((key) => toProblem([...issue.path, key], issue.message))
      : [toProblem(issue.path, issue.message)],
  );
  // Zod, liste yerine metin gelince hem türü hem uzunluğu bildirir; ikisi de aynı cümledir.
  const unique = new Map(problems.map((item) => [item.message, item]));
  throw new ServiceError("invalid_input", [...unique.values()]);
}
