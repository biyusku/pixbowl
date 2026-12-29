import { asc, count, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import * as z from "zod";
import { entries, foodNutrients, foods } from "../db/nutrition-schema.ts";
import { mine, read, type UserData, type UserTx, withoutOwner } from "../db/user.ts";
import { dayOf } from "./day.ts";
import { pageLimit, pageOffset, parseInput, strictObject } from "./input.ts";
import { byKey } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { matchesWords, normalizeText } from "./text.ts";
import { valuesWithoutWater } from "./water-nutrient.ts";

export type Food = Omit<typeof foods.$inferSelect, "user_id"> & { nutrients_per_100g: Record<string, number> };

/**
 * Yiyecekleri besin değerleriyle okur. Sıra, verilen kimliklerin sırasıdır; olmayan ve başkasının olan atlanır.
 * Kütüphaneden çıkarılmış olan gelir (`deleted_at` dolu): eski kaydı düzeltilebilir ve indirilen dosyada bulunur.
 */
export async function readFoods(user: UserTx, ids: number[]): Promise<Food[]> {
  const byId = new Map<number, Food>();
  for (const row of await user.tx.select(withoutOwner(foods)).from(foods).where(mine(foods, user, inArray(foods.id, ids)))) {
    byId.set(row.id, { ...row, nutrients_per_100g: {} });
  }
  for (const { food_id, nutrient_key, amount } of await user.tx
    .select()
    .from(foodNutrients)
    .where(inArray(foodNutrients.food_id, [...byId.keys()]))
    .orderBy(byKey(foodNutrients.nutrient_key))) {
    const food = byId.get(food_id);
    if (food) food.nutrients_per_100g[nutrient_key] = amount;
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}

export const searchFoodsInput = strictObject({
  query: z.string("metin olmalı").optional().describe("Ad, eş ad ya da marka; parçası da yeter. Verilmezse hepsi"),
  limit: pageLimit,
  offset: pageOffset,
});

/** Kullanım puanında bir kaydın ağırlığı bu kadar günde yarıya iner. */
const USE_HALF_LIFE_DAYS = 7;
/** Bundan eski kayıtların ağırlığı binde birin altındadır, okunmaz. */
const USE_WINDOW_DAYS = 70;

const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/**
 * Yiyeceğin ne kadar son ve ne kadar sık kullanıldığı: silinmemiş her kaydı, yaşının yarılanma süresine
 * göre azalan bir ağırlıkla sayar. Dün bir kez yenen (0,9) üç hafta önce üç kez yenenden (0,4) öne
 * geçer; geçen hafta her gün yenen (yaklaşık 5) ikisinden de öndedir. Hiç kullanılmamış yiyecek 0'dır.
 */
async function usageScores(user: UserTx, today: string): Promise<Map<number, number>> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - USE_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const scores = new Map<number, number>();
  const rows = await user.tx
    .select({ food_id: entries.food_id, day: entries.day, uses: count() })
    .from(entries)
    .where(mine(entries, user, isNotNull(entries.food_id), isNull(entries.deleted_at), gte(entries.day, from)))
    .groupBy(entries.food_id, entries.day)
    // Küsuratlı ağırlıkların toplamı sıraya bağlıdır; eşit yiyecekler her aramada aynı sırada kalsın.
    .orderBy(asc(entries.food_id), asc(entries.day));
  for (const { food_id, day, uses } of rows) {
    if (food_id === null) continue;
    const age = Math.max(0, daysBetween(day, today));
    scores.set(food_id, (scores.get(food_id) ?? 0) + uses * 0.5 ** (age / USE_HALF_LIFE_DAYS));
  }
  return scores;
}

/**
 * Yazım farkını hoş görür ama tahmin yürütmez: aranan bütün sözcükler adda, eş adlarda ya da markada
 * geçmiyorsa sonuç yoktur. Kişisel kütüphane birkaç yüz satır olduğu için eşleşme bellekte yapılır.
 *
 * Sıra: adı aranan metne tam eşit olan, sonra son ve sık kullanılan, sonra alfabetik. Metin yoksa
 * ilk sırada her gün yenenler durur; ekleme penceresi bu sırayla açılır.
 */
export async function searchFoods(
  user: UserData,
  input: z.input<typeof searchFoodsInput> = {},
  now = new Date(),
): Promise<{ foods: Food[]; total: number }> {
  const { query, limit, offset } = parseInput(searchFoodsInput, input);
  const wanted = query === undefined ? undefined : normalizeText(query);
  if (wanted === "") return { foods: [], total: 0 };

  return read(user, async (user) => {
    const library = await user.tx
      .select({ id: foods.id, name: foods.name, brand: foods.brand, aliases: foods.aliases })
      .from(foods)
      .where(mine(foods, user, isNull(foods.deleted_at)));
    const matches = library
      .map(({ id, name, brand, aliases }) => {
        const names = [name, ...aliases].map(normalizeText);
        return { id, name, names, text: [...names, normalizeText(brand ?? "")].join(" ") };
      })
      .filter(({ text }) => wanted === undefined || matchesWords(wanted, text));
    const scores = await usageScores(user, dayOf(now, await getProfile(user)));
    const score = (id: number) => scores.get(id) ?? 0;
    matches.sort((a, b) => {
      const exact = wanted === undefined ? 0 : Number(b.names.includes(wanted)) - Number(a.names.includes(wanted));
      return exact || score(b.id) - score(a.id) || a.name.localeCompare(b.name, "tr") || a.id - b.id;
    });
    const page = matches.slice(offset, offset + limit).map(({ id }) => id);
    const found = await readFoods(user, page);
    // Su ayrılmadan önce yazılmış su değeri yiyeceğin besini sayılmaz.
    return { foods: found.map((food) => ({ ...food, nutrients_per_100g: valuesWithoutWater(food.nutrients_per_100g) })), total: matches.length };
  });
}
