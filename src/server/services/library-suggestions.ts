import { between, isNull } from "drizzle-orm";
import { entries, foods } from "../db/nutrition-schema.ts";
import { mine, type UserTx } from "../db/user.ts";
import type { Entry } from "./entries.ts";
import { normalizeText } from "./text.ts";

/** Sık yenen ama kütüphanede olmayan: kaydının kimliği, adı ve kaç ayrı günde yendiği. */
export type LibrarySuggestion = { entry_id: number; name: string; days: number };

const WINDOW_DAYS = 30;
const FREQUENT_DAYS = 3;
/** Yanıta sığsın diye; kalanlar bir sonraki kayıtta yine önerilir. */
const MAX_SUGGESTIONS = 10;

/** Adın sözcük kümesi: "Acılı makarna" ile "makarna, acılı" aynıdır. Benzerlik tahmini yapılmaz. */
const wordsOf = (name: string) => [...new Set(normalizeText(name).split(" "))].sort().join(" ");

/**
 * Az önce yazılan serbest kayıtlardan, bugün dahil son 30 günün en az 3 ayrı gününde serbest yazılmış olanlar.
 * Gün sayılır: bir günde üç kez yenen sık yenen değildir. Kütüphanede adı geçen önerilmez; kullanıcının çıkardığı
 * yiyecek de buna dahildir, yoksa asistan onu geri eklerdi.
 */
export async function suggestForLibrary(user: UserTx, created: Pick<Entry, "id" | "name" | "food_id">[], today: string): Promise<LibrarySuggestion[]> {
  const candidates = new Map<string, LibrarySuggestion>();
  for (const { id, name, food_id } of created) {
    const words = wordsOf(name);
    if (food_id === null && words !== "") candidates.set(words, { entry_id: id, name, days: 0 });
  }
  if (candidates.size === 0) return [];

  const from = new Date(Date.parse(`${today}T00:00:00Z`) - (WINDOW_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const eaten = await user.tx
    .selectDistinct({ name: entries.name, day: entries.day })
    .from(entries)
    .where(mine(entries, user, between(entries.day, from, today), isNull(entries.food_id), isNull(entries.deleted_at)));
  const days = new Map<string, Set<string>>();
  for (const { name, day } of eaten) {
    const words = wordsOf(name);
    if (candidates.has(words)) days.set(words, (days.get(words) ?? new Set()).add(day));
  }
  const frequent = [...candidates].flatMap(([words, suggestion]) => {
    const count = days.get(words)?.size ?? 0;
    return count >= FREQUENT_DAYS ? [{ ...suggestion, words, days: count }] : [];
  });
  if (frequent.length === 0) return [];

  const library = await user.tx.select({ name: foods.name, brand: foods.brand, aliases: foods.aliases }).from(foods).where(mine(foods, user));
  const known = new Set(library.flatMap(({ name, brand, aliases }) => [name, `${brand ?? ""} ${name}`, ...aliases].map(wordsOf)));
  return frequent
    .filter(({ words }) => !known.has(words))
    .sort((a, b) => b.days - a.days || a.entry_id - b.entry_id)
    .slice(0, MAX_SUGGESTIONS)
    .map(({ words: _words, ...suggestion }) => suggestion);
}
