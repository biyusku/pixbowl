import { isDeepStrictEqual } from "node:util";
import { desc, eq, inArray, lt } from "drizzle-orm";
import * as z from "zod";
import { mine, read, type UserData, type UserTx, withoutOwner } from "../db/user.ts";
import { AUDITED_ENTITIES, auditLog, entries, nutrients } from "../db/nutrition-schema.ts";
import { clockTime, dayOf } from "./day.ts";
import type { Entry } from "./entries.ts";
import type { Food } from "./foods.ts";
import { oneOf, pageLimit, parseInput, strictObject } from "./input.ts";
import { listNutrients } from "./nutrients.ts";
import { getProfile, type Profile } from "./profile.ts";
import { nutrientRounder, roundAmount } from "./round.ts";
import type { Target } from "./targets.ts";
import type { Drink } from "./water.ts";
import { isWater } from "./water-nutrient.ts";

export const listChangesInput = strictObject({
  entity: oneOf(AUDITED_ENTITIES).optional(),
  entity_id: z.string("metin olmalı").optional(),
  limit: pageLimit,
  before_id: z.int("tam sayı olmalı").optional().describe("Önceki sayfanın next_before_id değeri"),
});

export type Change = Omit<typeof auditLog.$inferSelect, "user_id">;

/**
 * Kullanıcının bütün yazmalarının ham günlüğü, en yenisi başta: değerler saklandığı gibidir. Devamı varsa
 * `next_before_id` doludur.
 */
export async function listChanges(
  user: UserData,
  input: z.input<typeof listChangesInput> = {},
): Promise<{ changes: Change[]; next_before_id: number | null }> {
  const { entity, entity_id, limit, before_id } = parseInput(listChangesInput, input);
  return read(user, async (user) => {
    const rows = await user.tx
      .select(withoutOwner(auditLog))
      .from(auditLog)
      .where(
        mine(
          auditLog,
          user,
          entity && eq(auditLog.entity, entity),
          entity_id === undefined ? undefined : eq(auditLog.entity_id, entity_id),
          before_id === undefined ? undefined : lt(auditLog.id, before_id),
        ),
      )
      .orderBy(desc(auditLog.id))
      .limit(limit + 1);
    const changes = rows.slice(0, limit);
    return { changes, next_before_id: rows.length > limit ? (changes.at(-1)?.id ?? null) : null };
  });
}

export const getHistoryInput = listChangesInput.pick({ limit: true, before_id: true });

/** Bir alanın gösterilecek değeri. null bilinmiyor ya da yok demektir; `target` alanında hedefin kaldırıldığını söyler. */
export type HistoryValue = string | number | boolean | string[] | Pick<Target, "amount" | "type"> | null;

export type HistoryChange = Pick<Change, "id" | "at" | "actor" | "entity" | "action"> & {
  /** Değişikliğin yapıldığı gün ve yerel saat. Gün başlangıcından önce yapılan iş önceki günündür. */
  day: string;
  time: string;
  subject: {
    /** Kaydın ya da yiyeceğin (değişiklikten sonraki) adı, hedefte ve suda besinin adı. Profilin adı yoktur. */
    name: string | null;
    /** Hedefte ve suda besinin birimi. */
    unit: string | null;
    /** Kaydın bugünkü günü, suyun günü ya da hedefin başladığı gün. */
    day: string | null;
  };
  /** Düzeltmede (`update`) değişen alanlar, en anlamlısı başta. Yuvarlanınca aynı çıkan alan yoktur. */
  changed: { field: string; before: HistoryValue; after: HistoryValue }[];
  /** Öteki işlemlerde bilinen değerler, aynı sırayla. */
  values: { field: string; value: HistoryValue }[];
};

export type History = {
  today: string;
  changes: HistoryChange[];
  next_before_id: number | null;
};

type Snapshot = Record<string, unknown>;

/**
 * Bir satırın gösterilecek alanları, en anlamlısı başta: gram değişince bütün besinler de değişir, öne çıkan gramdır.
 * Burada adı geçmeyen alan (satır numarası, yenebilir oran, silinme zamanı…) dışarı çıkmaz.
 */
async function fieldReader(user: UserTx, time_zone: string) {
  const tracked = await listNutrients(user.tx);
  const round = nutrientRounder(tracked);
  const amount = (value: number | null | undefined) => (value == null ? null : roundAmount(value));
  const nutrientFields = (values: Record<string, number> = {}): Record<string, HistoryValue> =>
    Object.fromEntries(
      tracked.map(({ key }) => [`nutrients.${key}`, values[key] === undefined ? null : round(key, values[key])]),
    );

  const readers: Record<Change["entity"], (row: Snapshot) => Record<string, HistoryValue | undefined>> = {
    entry(row) {
      const entry = row as Partial<Entry>;
      return {
        grams: amount(entry.grams),
        edible_grams: amount(entry.edible_grams),
        meal: entry.meal,
        day: entry.day,
        time: entry.eaten_at ? clockTime(new Date(entry.eaten_at), time_zone) : null,
        ...nutrientFields(entry.nutrients),
        quantity_text: entry.quantity_text,
        name: entry.name,
        grams_basis: entry.grams_basis,
        note: entry.note,
        confidence: entry.confidence,
        source: entry.source,
      };
    },
    food(row) {
      const food = row as Partial<Food>;
      return {
        ...nutrientFields(food.nutrients_per_100g),
        default_portion_g: amount(food.default_portion_g),
        name: food.name,
        brand: food.brand,
        aliases: food.aliases?.length ? food.aliases : null,
        source: food.source,
        verified: food.verified,
      };
    },
    target(row) {
      const { amount: value, type, valid_from } = row as { amount: number | null } & Omit<Target, "amount">;
      return { target: value === null ? null : { amount: value, type }, valid_from };
    },
    profile(row) {
      const profile = row as Partial<Profile>;
      return {
        weight_kg: amount(profile.weight_kg),
        height_cm: amount(profile.height_cm),
        birth_year: profile.birth_year,
        sex: profile.sex,
        activity_level: profile.activity_level,
        goal: profile.goal,
        time_zone: profile.time_zone,
        day_start: profile.day_start,
      };
    },
    water(row) {
      const { amount_ml, day, drunk_at } = row as Drink;
      return { amount_ml, day, time: drunk_at ? clockTime(new Date(drunk_at), time_zone) : null };
    },
  };
  return ({ entity }: Change, row: Snapshot) => readers[entity](row);
}

/** Kabuklu tartılmayan kayıtta yenen gram, gramın aynısıdır; ikinci kez gösterilmez. */
const SHELL_FIELDS = new Set(["edible_grams", "grams_basis"]);
const isWithShell = (row: Snapshot | null) => row?.grams_basis === "with_shell";

/**
 * Neyin değiştiği, en yenisi başta. Günlükteki yuvarlanmamış satırlar burada karşılaştırılır ve uygulamanın geri
 * kalanıyla aynı yuvarlanır. Yalnızca günlüğün bildiği söylenir: yeni bir günden başlayan hedefin satırında önceki
 * hedef yoktur ve tahmin edilmez.
 */
export async function getHistory(user: UserData, input: z.input<typeof getHistoryInput> = {}, now = new Date()): Promise<History> {
  return read(user, async (user) => {
    const { changes: rows, next_before_id } = await listChanges(user, parseInput(getHistoryInput, input));
    const profile = await getProfile(user);
    const fieldsOf = await fieldReader(user, profile.time_zone);
    // Artık izlenmeyen besinin hedefi de adıyla görünür.
    const names = await user.tx.select({ key: nutrients.key, name: nutrients.name, unit: nutrients.unit }).from(nutrients);
    const nutrientOf = new Map(names.map((row) => [row.key, row]));
    const waterNutrient = names.find(isWater);
    const entryIds = rows.filter(({ entity }) => entity === "entry").map(({ entity_id }) => Number(entity_id));
    const ownEntries = mine(entries, user, inArray(entries.id, entryIds));
    const days = await user.tx.select({ id: entries.id, day: entries.day }).from(entries).where(ownEntries);
    const entryDays = new Map(days.map(({ id, day }) => [id, day]));
    // Kayda su ayrılmadan önce yazılmış su değeri, kaydın besinleri arasında artık gösterilmez.
    const oldWater = `nutrients.${waterNutrient?.key}`;

    const subjectDay = ({ entity, entity_id }: Change, latest: Snapshot): string | null => {
      if (entity === "entry") return entryDays.get(Number(entity_id)) ?? null;
      return ((entity === "target" ? latest.valid_from : entity === "water" ? latest.day : null) ?? null) as string | null;
    };

    const changes = rows.map((row): HistoryChange => {
      const { id, at, actor, entity, entity_id, action, before, after } = row;
      const latest = after ?? before ?? {};
      const nutrient = entity === "target" ? nutrientOf.get(entity_id) : entity === "water" ? waterNutrient : undefined;
      const subject = {
        name: entity === "target" ? (nutrient?.name ?? entity_id) : (nutrient?.name ?? (latest.name as string | undefined) ?? null),
        unit: nutrient?.unit ?? null,
        day: subjectDay(row, latest),
      };

      const shown = Object.entries(fieldsOf(row, latest))
        .filter(([field]) => !SHELL_FIELDS.has(field) || isWithShell(before) || isWithShell(after))
        .map(([field, value]) => ({ field, value: value ?? null }));
      const previous = action === "update" && before ? fieldsOf(row, before) : undefined;
      return {
        id,
        at,
        day: dayOf(new Date(at), profile),
        time: clockTime(new Date(at), profile.time_zone),
        actor,
        entity,
        action,
        subject,
        changed: previous
          ? shown
              .map(({ field, value }) => ({ field, before: previous[field] ?? null, after: value }))
              .filter((change) => !isDeepStrictEqual(change.before, change.after))
          : [],
        values: previous ? [] : shown.filter(({ field, value }) => field !== oldWater && (value !== null || field === "target")),
      };
    });
    return { today: dayOf(now, profile), changes, next_before_id };
  });
}
