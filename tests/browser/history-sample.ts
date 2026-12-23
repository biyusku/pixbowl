import { createEntries, deleteEntry, restoreEntry, updateEntry } from "../../src/server/services/entries.ts";
import { createFood } from "../../src/server/services/foods.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import type { asClaude } from "./sample.ts";

type Claude = ReturnType<typeof asClaude>;
type Db = Claude["db"];

/** O anda yapılmış gibi: "2026-12-19T14:20" (İstanbul). */
const at = (actor: "claude" | "manual") => (time: string) => ({ actor, now: new Date(`${time}:00+03:00`) });
export const claudeAt = at("claude");
export const senAt = at("manual");

/** Kaydı, yiyeceği, hedefi ve geçmişi olmayan veritabanı; numaralar baştan başlar. */
export const clearHistory = ({ db }: Claude) =>
  db.$client.exec(`
    delete from entry_nutrients; delete from entries; delete from food_nutrients; delete from foods; delete from targets;
    delete from audit_log; delete from sqlite_sequence where name in ('entries', 'foods', 'audit_log', 'targets');
    update profile set birth_year = null, sex = null, height_cm = null, weight_kg = null, activity_level = null, goal = null,
      time_zone = 'Europe/Istanbul', day_start = '04:00';
  `);

const entry = async (db: Db, context: ReturnType<typeof claudeAt>, over: object) =>
  (await createEntries(db, context, {
    entries: [{ eaten_at: context.now.toISOString(), meal: "lunch", source: "database", confidence: "medium", nutrients: { energy: 100 }, ...over } as never],
  })).entries[0]!.id;

/** Örnek ekrandaki iki gün (docs/tasarim/ornek-gecmis.png): 19 Aralık bugün, 18 Aralık dün. Öncesinde birkaç eski satır. */
export async function addSampleHistory({ db }: Claude) {
  await updateProfile(db, claudeAt("2026-12-14T09:00"), { weight_kg: 78, height_cm: 180, birth_year: 1990, sex: "male", activity_level: "light", goal: "lose" });
  const chicken = (await createFood(db, claudeAt("2026-12-15T12:00"), {
    name: "Tavuk göğsü", brand: null, aliases: [], edible_ratio: null, default_portion_g: 200, source: "database", verified: true,
    nutrients_per_100g: { energy: 165, protein: 31, fat: 3.6, calcium: 15, iron: 1 },
  })).food.id;
  const ayran = await entry(db, claudeAt("2026-12-15T13:00"), { name: "Ayran", grams: 200, nutrients: { energy: 74, protein: 3.4, sodium: 110 } });
  const ceviz = await entry(db, claudeAt("2026-12-15T16:00"), { name: "Ceviz", meal: "snack", grams: 30, nutrients: { energy: 196, fat: 19.6 } });
  await deleteEntry(db, senAt("2026-12-15T16:05"), { id: ceviz });

  await createFood(db, claudeAt("2026-12-18T19:12"), {
    name: "Ev yapımı mercimek çorbası", brand: null, aliases: ["mercimek", "annemin çorbası"], edible_ratio: null, default_portion_g: 250,
    source: "general_estimate", verified: false, nutrients_per_100g: { energy: 62, protein: 3.6, carbs: 9.1, fat: 1.4, fiber: 1.9, iron: 1.1 },
  });
  await updateProfile(db, senAt("2026-12-18T19:30"), { weight_kg: 76 });
  await restoreEntry(db, claudeAt("2026-12-18T20:05"), { id: ceviz });
  await setTargets(db, senAt("2026-12-18T22:41"), { targets: [{ nutrient_key: "sodium", amount: 2000, type: "max", valid_from: "2026-12-18" }] });

  await entry(db, claudeAt("2026-12-19T08:15"), { name: "Yulaf ezmesi", meal: "breakfast", grams: 60, nutrients: { energy: 233, protein: 10.1, carbs: 39.8, fat: 4.1 } });
  await deleteEntry(db, senAt("2026-12-19T12:58"), { id: ayran });
  await entry(db, claudeAt("2026-12-19T13:10"), { name: "Pilav", grams: 180, nutrients: { energy: 234, protein: 4.9, carbs: 50.6 } });
  const lunch = claudeAt("2026-12-19T13:10");
  const { entries } = await createEntries(db, lunch, {
    entries: [{ eaten_at: lunch.now.toISOString(), meal: "lunch", food_id: chicken, grams: 200, source: "weighed", confidence: "high" }],
  });
  await updateEntry(db, senAt("2026-12-19T14:20"), { id: entries[0]!.id, grams: 250 });
}
