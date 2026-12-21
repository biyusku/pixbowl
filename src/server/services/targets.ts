import { and, asc, desc, eq, lte } from "drizzle-orm";
import * as z from "zod";
import type { Db, Reader } from "../db/client.ts";
import { TARGET_TYPES, targets } from "../db/nutrition-schema.ts";
import { dayOf } from "./day.ts";
import { type Problem, problem, ServiceError } from "./errors.ts";
import { isoDate, oneOf, parseInput, positiveNumber, strictObject } from "./input.ts";
import { listNutrients, type Nutrient, nutrientKeyChecker } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { nutrientRounder } from "./round.ts";
import { metRangeOf, TARGET_TYPE_MEANING } from "./status.ts";
import { type WriteContext, write } from "./write.ts";

export type Target = { amount: number; type: (typeof TARGET_TYPES)[number]; valid_from: string };

/** Verilen günde geçerli hedefler, besin anahtarına göre. Hedefsiz besin listede yoktur. */
export function targetsOn(db: Reader, day: string): Map<string, Target> {
  const rows = db.select().from(targets).where(lte(targets.valid_from, day)).orderBy(asc(targets.valid_from)).all();
  const current = new Map<string, Target>();
  for (const { nutrient_key, amount, type, valid_from } of rows) {
    // Tarih sırasıyla gelir: sonraki satır öncekinin yerine geçer, boş miktar hedefi kaldırır.
    if (amount === null) current.delete(nutrient_key);
    else current.set(nutrient_key, { amount, type, valid_from });
  }
  return current;
}

export const getTargetsInput = strictObject({ date: isoDate.optional().describe("Verilmezse bugün") });

export type TargetList = {
  date: string;
  targets: (Nutrient & {
    target: Target | null;
    /** `around` hedefte tamam sayılan aralığın iki ucu, besinin biriminde; öteki türlerde null. */
    met_amounts: { from: number; to: number } | null;
  })[];
};

/** Bütün besinler, o günkü hedefleriyle. Hedefsiz besinde `target` null'dır. */
export function getTargets(db: Reader, input: z.input<typeof getTargetsInput> = {}, now = new Date()): TargetList {
  const { date = dayOf(now, getProfile(db)) } = parseInput(getTargetsInput, input);
  const current = targetsOn(db, date);
  const nutrients = listNutrients(db);
  const round = nutrientRounder(nutrients);
  return {
    date,
    targets: nutrients.map((nutrient) => {
      const target = current.get(nutrient.key) ?? null;
      const range = metRangeOf(target);
      const amountAt = (percent: number) => round(nutrient.key, ((target?.amount ?? 0) * percent) / 100);
      return { ...nutrient, target, met_amounts: range && { from: amountAt(range.from), to: amountAt(range.to) } };
    }),
  };
}

export const getTargetHistoryInput = strictObject({ nutrient_key: z.string("besin anahtarı olmalı") });

export type TargetHistory = {
  /** Hedeflerin karşılaştırıldığı gün. */
  today: string;
  /**
   * Besinin bütün hedef satırları, en yenisi başta. `amount` null ise hedef o gün kaldırılmıştır.
   * current: bugün geçerli olan (en çok bir tane). upcoming: henüz başlamadı. past: yerine yenisi geçti.
   */
  history: { amount: number | null; type: Target["type"]; valid_from: string; state: "upcoming" | "current" | "past" }[];
};

/** Bir besinin hedef geçmişi. İleri tarihli hedef yalnızca burada görünür, `getTargets` onu bugün vermez. */
export function getTargetHistory(
  db: Reader,
  input: z.input<typeof getTargetHistoryInput>,
  now = new Date(),
): TargetHistory {
  const { nutrient_key } = parseInput(getTargetHistoryInput, input);
  const unknown = nutrientKeyChecker(db)(nutrient_key, { field: "nutrient_key", received: nutrient_key });
  if (unknown) throw new ServiceError("invalid_input", [unknown]);
  const today = dayOf(now, getProfile(db));
  const rows = db
    .select({ amount: targets.amount, type: targets.type, valid_from: targets.valid_from })
    .from(targets)
    .where(eq(targets.nutrient_key, nutrient_key))
    .orderBy(desc(targets.valid_from))
    .all();
  const current = rows.find(({ valid_from }) => valid_from <= today);
  return {
    today,
    history: rows.map((row) => ({
      ...row,
      state: row === current ? "current" : row.valid_from > today ? "upcoming" : "past",
    })),
  };
}

const targetInput = strictObject({
  nutrient_key: z.string("besin anahtarı olmalı").describe('Besinin get_meta\'daki anahtarı, örnek: "protein"'),
  amount: positiveNumber.nullable().describe("Günlük miktar, besinin kendi biriminde. null hedefi kaldırır"),
  type: oneOf(TARGET_TYPES).describe(TARGET_TYPE_MEANING),
  valid_from: isoDate.describe("Hedefin geçerli olduğu ilk gün"),
});

const targetCount = "1 ile 100 arasında hedef içeren liste olmalı";
export const setTargetsInput = strictObject({
  targets: z.array(targetInput, targetCount).min(1, targetCount).max(100, targetCount),
});

export type TargetChange = z.output<typeof targetInput>;

/**
 * Hedefi bir tarihten itibaren değiştirir; önceki günler eski hedefiyle kalır. Aynı besin ve aynı
 * tarih için ikinci kez çağrılırsa o tarihteki hedefi düzeltir.
 */
export function setTargets(
  db: Db,
  context: WriteContext,
  input: z.input<typeof setTargetsInput>,
): { changed: TargetChange[]; current: TargetList } {
  const changes = parseInput(setTargetsInput, input).targets;
  return write(db, context, "set_targets", input, ({ tx, now, record }) => {
    const checkKey = nutrientKeyChecker(tx);
    const seen = new Set<string>();
    const problems = changes.flatMap(({ nutrient_key, valid_from }, index): Problem[] => {
      const position = index + 1;
      const unknown = checkKey(nutrient_key, { position, field: "nutrient_key", received: nutrient_key });
      if (unknown) return [unknown];
      const id = `${nutrient_key} ${valid_from}`;
      if (!seen.has(id)) {
        seen.add(id);
        return [];
      }
      const expected = "aynı besin ve başlangıç tarihi için listede bir kez geçmeli";
      return [problem({ position, field: "nutrient_key", received: nutrient_key, expected })];
    });
    if (problems.length > 0) throw new ServiceError("invalid_input", problems);

    for (const change of changes) {
      const { nutrient_key, amount, type, valid_from } = change;
      const row = and(eq(targets.nutrient_key, nutrient_key), eq(targets.valid_from, valid_from));
      const before = tx.select().from(targets).where(row).get();
      const after = tx
        .insert(targets)
        .values(change)
        .onConflictDoUpdate({ target: [targets.nutrient_key, targets.valid_from], set: { amount, type } })
        .returning()
        .get();
      record({ entity: "target", entity_id: nutrient_key, action: before ? "update" : "create", before, after });
    }
    return { changed: changes, current: getTargets(tx, {}, now) };
  });
}
