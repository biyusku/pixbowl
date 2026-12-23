import { asc, desc, eq } from "drizzle-orm";
import * as z from "zod";
import { only } from "../db/client.ts";
import { mine, read, type UserData, type UserDb, type UserTx, withoutOwner } from "../db/user.ts";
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
export type TargetsOn = (day: string) => Map<string, Target>;

/** Hedefleri bir kez okur; aralıktaki her gün için yeniden sorgu gerekmez. */
export async function readTargets(user: UserTx): Promise<TargetsOn> {
  const rows = await user.tx.select().from(targets).where(mine(targets, user)).orderBy(asc(targets.valid_from));
  return (day) => {
    const current = new Map<string, Target>();
    for (const { nutrient_key, amount, type, valid_from } of rows) {
      if (valid_from > day) break;
      // Tarih sırasıyla gelir: sonraki satır öncekinin yerine geçer, boş miktar hedefi kaldırır.
      if (amount === null) current.delete(nutrient_key);
      else current.set(nutrient_key, { amount, type, valid_from });
    }
    return current;
  };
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
export async function getTargets(user: UserData, input: z.input<typeof getTargetsInput> = {}, now = new Date()): Promise<TargetList> {
  return read(user, async (user) => {
    const { date = dayOf(now, await getProfile(user)) } = parseInput(getTargetsInput, input);
    const current = (await readTargets(user))(date);
    const nutrients = await listNutrients(user.tx);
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
  });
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
export async function getTargetHistory(
  user: UserData,
  input: z.input<typeof getTargetHistoryInput>,
  now = new Date(),
): Promise<TargetHistory> {
  const { nutrient_key } = parseInput(getTargetHistoryInput, input);
  return read(user, async (user) => {
    const unknown = (await nutrientKeyChecker(user.tx))(nutrient_key, { field: "nutrient_key", received: nutrient_key });
    if (unknown) throw new ServiceError("invalid_input", [unknown]);
    const today = dayOf(now, await getProfile(user));
    const rows = await user.tx
      .select({ amount: targets.amount, type: targets.type, valid_from: targets.valid_from })
      .from(targets)
      .where(mine(targets, user, eq(targets.nutrient_key, nutrient_key)))
      .orderBy(desc(targets.valid_from));
    const current = rows.find(({ valid_from }) => valid_from <= today);
    return {
      today,
      history: rows.map((row) => ({
        ...row,
        state: row === current ? "current" : row.valid_from > today ? "upcoming" : "past",
      })),
    };
  });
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
export async function setTargets(
  user: UserDb,
  context: WriteContext,
  input: z.input<typeof setTargetsInput>,
): Promise<{ changed: TargetChange[]; current: TargetList }> {
  const changes = parseInput(setTargetsInput, input).targets;
  return write(user, context, "set_targets", input, async ({ user, now, record }) => {
    const checkKey = await nutrientKeyChecker(user.tx);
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
      const row = mine(targets, user, eq(targets.nutrient_key, nutrient_key), eq(targets.valid_from, valid_from));
      const [before] = await user.tx.select(withoutOwner(targets)).from(targets).where(row);
      const after = only(
        await user.tx
          .insert(targets)
          .values({ ...change, user_id: user.userId })
          .onConflictDoUpdate({ target: [targets.user_id, targets.nutrient_key, targets.valid_from], set: { amount, type } })
          .returning(withoutOwner(targets)),
      );
      await record({ entity: "target", entity_id: nutrient_key, action: before ? "update" : "create", before, after });
    }
    return { changed: changes, current: await getTargets(user, {}, now) };
  });
}
