import { asc } from "drizzle-orm";
import { nutrients as nutrientTable, entries, foods, targets, water } from "../db/nutrition-schema.ts";
import { mine, read, type UserData } from "../db/user.ts";
import { readConnections } from "../auth/connections.ts";
import { readConsents } from "./consents.ts";
import { dayOf } from "./day.ts";
import { entryRounder, readEntries } from "./entries.ts";
import { readFoods } from "./foods.ts";
import { getHistory } from "./history.ts";
import { byKey } from "./nutrients.ts";
import { getProfile } from "./profile.ts";
import { readDrinks } from "./water.ts";

/** İndirilen dosyanın biçimi. Bir alanın adı ya da anlamı değişirse artırılır. */
export const EXPORT_VERSION = 1;

/** Dosyayı uygulamayı bilmeyen biri de okuyabilsin. */
const NOTES = [
  "null: değer bilinmiyor. Sıfır ise gerçekten sıfırdır.",
  "Besinlerin adı ve birimi nutrients listesindedir; bütün besin miktarları ve hedefler o birimdedir.",
  "consents: verinin işlenmesine verilen açık rıza; hangi metinlerin hangi sürümüne, ne zaman.",
  "connections: hesabına bağladığın uygulamalar ve en son ne zaman kullanıldıkları.",
  "targets: hedef valid_from gününden, aynı besinin sonraki satırına kadar geçerlidir. amount null ise hedef o gün kaldırılmıştır. type: min en az, max en çok, around yaklaşık.",
  "foods: nutrients_per_100g, 100 gram yenebilir kısım başınadır. deleted_at doluysa yiyecek o an kütüphaneden çıkarılmıştır; ondan yapılmış kayıtlar durur.",
  "entries: nutrients, kaydın tamamınındır ve sitedeki listelerden iki ondalık hane ince yazılır. grams tartılan gramdır, grams_basis with_shell ise kabuğuyla tartılmıştır; edible_grams yenen kısımdır. deleted_at doluysa kayıt o an silinmiştir ve toplamlara girmez.",
  "water: içilen su. drunk_at yoksa saati bilinmiyordur. deleted_at doluysa kayıt o an silinmiştir ve toplamlara girmez. foods ve entries içindeki water değerleri su ayrı tutulmadan öncedendir, günün su toplamına girmez.",
  "history: yapılan değişiklikler, en yenisi başta. actor: claude, chatgpt ya da manual (siteden). day ve time, profildeki saat dilimiyledir; at UTC'dir.",
];
const UNITS = { grams: "g", edible_grams: "g", default_portion_g: "g", height_cm: "cm", weight_kg: "kg", amount_ml: "ml" };

/** Bir kerede okunan ve yazılan satır sayısı: dolu bir hesabın bütün satırları aynı anda bellekte durmaz. */
const BATCH = 500;
async function* inBatches<Row>(rows: { id: number }[], readRows: (ids: number[]) => Promise<Row[]>): AsyncGenerator<Row[]> {
  for (let start = 0; start < rows.length; start += BATCH) yield await readRows(rows.slice(start, start + BATCH).map(({ id }) => id));
}

/** JSON dosyası, alan alan. Listelerin her satırında bir kayıt vardır: düz metin olarak da okunur. */
function jsonFile(stop?: AbortSignal) {
  const parts: Buffer<ArrayBuffer>[] = [];
  const add = (text: string) => parts.push(Buffer.from(text));
  const name = (field: string) => `${parts.length === 0 ? "{" : ","}\n${JSON.stringify(field)}: `;
  return {
    field: (field: string, value: unknown) => add(name(field) + JSON.stringify(value)),
    async list(field: string, batches: AsyncIterable<unknown[]> | Iterable<unknown[]>) {
      let separator = "\n";
      add(`${name(field)}[`);
      for await (const rows of batches) {
        stop?.throwIfAborted();
        if (rows.length === 0) continue;
        add(separator + rows.map((row) => JSON.stringify(row)).join(",\n"));
        separator = ",\n";
      }
      add(separator === "\n" ? "]" : "\n]");
    },
    end: () => [...parts, Buffer.from("\n}\n")],
  };
}

type ExportOptions = { now?: Date; /** Dosyayı bekleyen kalmayınca okuma yarıda bırakılır, bağlantı havuza döner. */ stop?: AbortSignal };

/**
 * Kullanıcının bütün verisi, tek bir anın haliyle. Kimliği ve istek kimlikleri girmez.
 *
 * @returns Dosyanın sırayla gönderilecek parçaları; birleştirmek belleği iki katına çıkarırdı.
 */
export async function exportData(user: UserData, { now = new Date(), stop }: ExportOptions = {}): Promise<{ day: string; parts: Buffer<ArrayBuffer>[] }> {
  return read(user, async (user) => {
    const profile = await getProfile(user);
    const day = dayOf(now, profile);
    const nutrients = await user.tx
      .select({ key: nutrientTable.key, name: nutrientTable.name, unit: nutrientTable.unit })
      .from(nutrientTable)
      .orderBy(asc(nutrientTable.sort_order), byKey(nutrientTable.key));
    // Bilinmeyen besin veritabanında satır değildir; dosyada açıkça null yazılır ki yok sanılmasın.
    const withUnknown = (known: Record<string, number>) =>
      Object.fromEntries(nutrients.map(({ key }): [string, number | null] => [key, known[key] ?? null]));

    const file = jsonFile(stop);
    file.field("format_version", EXPORT_VERSION);
    file.field("exported_at", now.toISOString());
    file.field("day", day);
    await file.list("notes", [NOTES]);
    file.field("units", UNITS);
    await file.list("nutrients", [nutrients]);
    file.field("profile", profile);
    await file.list("consents", [await readConsents(user)]);
    await file.list("connections", [(await readConnections(user)).map(({ name, last_used_at }) => ({ name, last_used_at }))]);

    const targetRows = await user.tx
      .select({ nutrient_key: targets.nutrient_key, amount: targets.amount, type: targets.type, valid_from: targets.valid_from })
      .from(targets)
      .where(mine(targets, user))
      .orderBy(byKey(targets.nutrient_key), asc(targets.valid_from));
    await file.list("targets", [targetRows]);

    const library = await user.tx.select({ id: foods.id }).from(foods).where(mine(foods, user)).orderBy(asc(foods.id));
    const foodBatches = inBatches(library, async (ids) =>
      (await readFoods(user, ids)).map((food) => ({ ...food, nutrients_per_100g: withUnknown(food.nutrients_per_100g) })),
    );
    await file.list("foods", foodBatches);

    const diary = await user.tx.select({ id: entries.id }).from(entries).where(mine(entries, user)).orderBy(asc(entries.day), asc(entries.id));
    const round = await entryRounder(user, { all: true });
    const entryBatches = inBatches(diary, async (ids) =>
      (await readEntries(user, ids)).map(round).map(({ precise_nutrients, ...entry }) => ({ ...entry, nutrients: withUnknown(precise_nutrients) })),
    );
    await file.list("entries", entryBatches);

    const drinks = await user.tx.select({ id: water.id }).from(water).where(mine(water, user)).orderBy(asc(water.day), asc(water.id));
    await file.list("water", inBatches(drinks, (ids) => readDrinks(user, ids)));

    async function* historyPages() {
      for (let before_id: number | null | undefined; before_id !== null; ) {
        const page = await getHistory(user, { limit: 200, before_id }, now);
        yield page.changes.map(({ id: _id, ...change }) => change);
        before_id = page.next_before_id;
      }
    }
    await file.list("history", historyPages());
    return { day, parts: file.end() };
  });
}
