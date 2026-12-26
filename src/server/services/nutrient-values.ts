import * as z from "zod";
import { type Problem, problem } from "./errors.ts";
import { MAX_AMOUNT, tooLarge } from "./input.ts";
import type { KeyChecker } from "./nutrients.ts";

const amount = "sıfır ya da pozitif sayı olmalı (bilinmiyorsa null)";

/** Besin anahtarından miktara, besinin kendi biriminde. Bilinmeyen değer yazılmaz ya da null yazılır. */
export const nutrientValues = z.record(
  z.string(),
  z.number(amount).nonnegative(amount).max(MAX_AMOUNT, tooLarge).nullable(),
  "besin anahtarı ve miktar çiftleri olmalı",
);

export type NutrientValues = z.output<typeof nutrientValues>;

export function unknownKeyProblems(
  checkKey: KeyChecker,
  values: NutrientValues,
  { position = null, field }: { position?: number | null; field: string },
): Problem[] {
  return Object.entries(values).flatMap(
    ([key, received]) => checkKey(key, { position, field: `${field}.${key}`, received }) ?? [],
  );
}

/** Gramdan ya da porsiyondan hesaplanan değer, girilen değerin sınırına uymuyorsa sorun verilen miktardadır. */
export function scaledValueProblems(
  values: Iterable<[key: string, amount: number]>,
  { position = null, grams, portions }: { position?: number | null; grams?: number | null; portions?: number | null },
): Problem[] {
  const over = [...values].filter(([, amount]) => amount > MAX_AMOUNT).map(([key]) => key);
  if (over.length === 0) return [];
  const expected = `hesaplanan besinleri ${MAX_AMOUNT} üstüne çıkarmamalı (${over.join(", ")})`;
  return [problem({ position, ...(portions == null ? { field: "grams", received: grams } : { field: "portions", received: portions }), expected })];
}

/** Bilinmeyenleri (null) ayıklar. Sıfır kalır: bilinen bir değerdir. */
export function knownValues(values: NutrientValues): [key: string, amount: number][] {
  return Object.entries(values).filter((entry): entry is [string, number] => entry[1] !== null);
}
