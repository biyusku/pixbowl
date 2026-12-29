/** İki kullanıcılı testlerin ortak parçaları: komşunun dolu verisi, bir kullanıcının ham satırları, atılan sorgular. */
import { getTableName } from "drizzle-orm";
import pg from "pg";
import { expect, vi } from "vitest";
import { oauthClient, oauthConsent } from "../src/server/db/auth-schema.ts";
import type { Db } from "../src/server/db/client.ts";
import { connections } from "../src/server/db/nutrition-schema.ts";
import type { UserDb } from "../src/server/db/user.ts";
import { createEntries, deleteEntry } from "../src/server/services/entries.ts";
import { updateProfile } from "../src/server/services/profile.ts";
import { setTargets } from "../src/server/services/targets.ts";
import { logWater } from "../src/server/services/water.ts";
import { addUser, TABLES } from "./database.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "./services/helpers.ts";
import { saveFood } from "./foods.ts";

export const NEIGHBOR_ID = "komsu-kimligi";
/** Komşunun yazdığı her adda ve notta geçer; başkasının yanıtında görünmemelidir. */
export const MARK = "KOMSU";
/** Komşunun satır numaraları buradan sonra başlar: öteki kullanıcının numaraları komşu olsa da olmasa da aynıdır. */
const FIRST_ID = 1000;
export const NEIGHBOR_FOODS = [FIRST_ID + 1, FIRST_ID + 2];
/** Üçü duran kayıt, sonuncusu silinmiş. */
export const NEIGHBOR_ENTRIES = [FIRST_ID + 1, FIRST_ID + 2, FIRST_ID + 3, FIRST_ID + 4];

/** İkisi duran su kaydı, sonuncusu silinmiş. */
export const NEIGHBOR_DRINKS = [FIRST_ID + 1, FIRST_ID + 2, FIRST_ID + 3];

export const NEIGHBOR_CONNECTION = FIRST_ID + 1;

/** Komşunun yazmaları da bu kimlikleri kullanır: istek kimlikleri kullanıcılar arasında çakışabilir. */
export const sharedKey = (index: number) => `ortak-${index}`;

const numberFrom = (db: Db, last: number) =>
  db.$client.query("select setval(oid, $1, $2) from pg_class where relkind = 'S' and relnamespace = 'public'::regnamespace", [
    Math.max(last, 1),
    last > 0,
  ]);

/**
 * Her türden veriyle dolu ikinci kullanıcı. Öteki kullanıcının yanıtını bozabilecek her şey bilerek aynı seçildi: yiyecek ve
 * kayıt adları, günler, besinler, hedef tarihleri, istek kimlikleri. Saat dilimi ve hedefleri ise farklıdır.
 * Boş veritabanında, öteki kullanıcının ilk yazmasından önce çağrılır.
 */
export async function addNeighbor(db: Db): Promise<UserDb> {
  await numberFrom(db, FIRST_ID);
  const neighbor = await addUser(db, NEIGHBOR_ID);
  let writes = 0;
  const context = () => ({ actor: "claude" as const, client_request_id: sharedKey(writes++) });
  await updateProfile(neighbor, context(), {
    birth_year: 1961, sex: "female", height_cm: 151, weight_kg: 47, activity_level: "sedentary", goal: "gain", time_zone: "Pacific/Auckland", day_start: "00:00",
  });
  await saveFood(neighbor, context(), { ...PUMPKIN_SEEDS, aliases: [MARK], nutrients_per_100g: { energy: 111 } });
  await saveFood(neighbor, context(), { ...PUMPKIN_SEEDS, name: `${MARK} çekirdek`, brand: MARK });
  await setTargets(neighbor, context(), {
    targets: ["energy", "protein", "iron", "sodium", "water"].flatMap((nutrient_key) =>
      ["2026-12-01", "2026-12-19"].map((valid_from) => ({ nutrient_key, amount: 7, type: "max" as const, valid_from })),
    ),
  });
  await createEntries(neighbor, context(), {
    entries: [
      libraryEntry({ food_id: NEIGHBOR_FOODS[0], note: MARK }),
      libraryEntry({ food_id: NEIGHBOR_FOODS[1], eaten_at: "2026-12-18", grams: 900 }),
      freeEntry({ name: `${MARK} çorbası`, eaten_at: "2026-12-19T14:00:00+03:00", nutrients: { energy: 5555, protein: 555, iron: 55 } }),
      freeEntry({ name: `${MARK} silinmiş`, meal: "snack" }),
    ],
  });
  await deleteEntry(neighbor, context(), { id: NEIGHBOR_ENTRIES[3] as number });
  // Siteden eklenmiş gibi: düğmenin miktarı ve günün toplamı öteki kullanıcıya sızarsa görülsün.
  await logWater(neighbor, { ...context(), actor: "manual" }, {
    drinks: [{ amount_ml: 777, drunk_at: "2026-12-19T14:00:00+03:00" }, { amount_ml: 888, drunk_at: "2026-12-18" }, { amount_ml: 999, day: "2026-12-19" }],
  });
  await logWater(neighbor, context(), { remove: NEIGHBOR_DRINKS.slice(2) });
  // Öteki kullanıcının atacağı sonraki istekler de komşunun kullanılmış bir kimliğine denk gelsin.
  while (writes < 30) await updateProfile(neighbor, context(), { weight_kg: 47 + writes });
  await addConnection(neighbor, String(NEIGHBOR_CONNECTION));
  await numberFrom(db, 0);
  return neighbor;
}

/**
 * Verilmiş ve kullanılmış bir izin, OAuth akışına girmeden. İstemci kendiliğinden Claude'unki değildir: kütüphane
 * onun kaydını ilk bağlanışta kendisi kurar, elle yazılmış satırı eksik bulur.
 */
export async function addConnection({ db, userId }: UserDb, id: string, clientId = "https://claude.ai/ornek-istemci") {
  const now = new Date();
  await db.insert(oauthClient).values({ id: clientId, clientId, name: "Claude", redirectUris: [] }).onConflictDoNothing();
  await db.insert(oauthConsent).values({ id, clientId, userId, scopes: [], createdAt: now, updatedAt: now });
  await db.insert(connections).values({ consent_id: id, user_id: userId, last_used_at: now.toISOString() });
}

/** `user_id` taşıyan bütün tablolar. Liste şemadan çıkar: yeni tablo ayrım testlerine kendiliğinden girer. */
export const OWNED = TABLES.filter(({ columns }) => columns.some(({ name }) => name === "user_id")).map(({ name }) => name);
/** Sahibi, bağlı olduğu satırın sahibi olan tablolar: tablo, üst tablo ve ona bağlayan sütun. */
const CHILDREN = TABLES.filter(({ name }) => !OWNED.includes(name)).flatMap(({ name, foreignKeys }) =>
  foreignKeys.flatMap((key) => {
    const { columns, foreignTable } = key.reference();
    const parent = getTableName(foreignTable);
    return OWNED.includes(parent) ? [{ name, parent, key: columns[0]?.name }] : [];
  }),
);
/** Kimsenin olmayan tablolar: ne sahibi yazar ne de sahibi olan bir satıra bağlıdır. */
export const SHARED = TABLES.map(({ name }) => name).filter((name) => !OWNED.includes(name) && !CHILDREN.some((child) => child.name === name));

/** Kullanıcının bütün kişisel satırları, ham haliyle. */
export async function rowsOf({ db, userId }: UserDb): Promise<Record<string, string[]>> {
  const rows: Record<string, string[]> = {};
  const read = async (table: string, from: string) => {
    const result = await db.$client.query<{ row: string }>(`select t::text as row from ${from} order by 1`, [userId]);
    rows[table] = result.rows.map(({ row }) => row);
  };
  for (const table of OWNED) await read(table, `${table} t where t.user_id = $1`);
  for (const { name, parent, key } of CHILDREN) {
    await read(name, `${name} t join ${parent} p on p.id = t.${key} where p.user_id = $1`);
  }
  return rows;
}

type Query = { text: string; values: unknown[] };

/** `run` sürerken sürücüye giden bütün sorgular. */
export async function queriesDuring(run: () => Promise<unknown>): Promise<Query[]> {
  const queries: Query[] = [];
  const query = pg.Client.prototype.query as (...args: any[]) => any;
  const spy = vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (this: pg.Client, ...args: any[]) {
    const [config, values] = args as [string | { text: string }, unknown];
    queries.push({ text: typeof config === "string" ? config : config.text, values: Array.isArray(values) ? values : [] });
    return query.apply(this, args);
  } as never);
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return queries;
}

/**
 * Kişisel tabloya giden her sorgunun sahibini söylediğini denetler: okuyan, değiştiren ve silen sorgu o tablonun
 * `user_id`'sini süzer, ekleyen sorgu yazar. Sonucu doğru çıksa bile koşulu unutulmuş sorgu burada düşer.
 *
 * @returns Denetlenen tabloların adları.
 */
export function expectOwned(queries: Query[], userId: string): Set<string> {
  const seen = new Set<string>();
  for (const { text, values } of queries) {
    for (const table of OWNED) {
      const touches = new RegExp(`\\b(from|join|update|into) "${table}"`).test(text);
      if (!touches) continue;
      seen.add(table);
      if (text.startsWith("insert")) {
        const columns = /\(([^)]*)\) values/.exec(text)?.[1]?.split(", ") ?? [];
        const rows = values.length > 0 ? [...text.matchAll(/\((?:(?:default|null|\$\d+|cast\([^)]*\))(?:, )?)+\)/g)] : [];
        expect(columns, text).toContain('"user_id"');
        expect(rows.length, text).toBeGreaterThan(0);
        for (const [row] of rows) {
          const placeholder = /\$(\d+)/.exec(row.slice(1, -1).split(", ")[columns.indexOf('"user_id"')] ?? "");
          expect(values[Number(placeholder?.[1]) - 1], text).toBe(userId);
        }
      } else {
        const condition = new RegExp(`"${table}"\\."user_id" = \\$(\\d+)`).exec(text.slice(text.indexOf(" where ")));
        expect(condition, `${table} sahibine bakılmadan okundu ya da yazıldı: ${text}`).not.toBeNull();
        expect(values[Number(condition?.[1]) - 1], text).toBe(userId);
      }
    }
  }
  return seen;
}

/** Yanıtta komşudan bir iz var mı: yazdığı bir ad, kimliği ya da satır numarası. */
export function expectNoTrace(response: unknown, label: string) {
  const text = JSON.stringify(response);
  expect(text, label).not.toContain(MARK);
  expect(text, label).not.toContain(NEIGHBOR_ID);
  expect(text, label).not.toMatch(/"(id|food_id|entity_id)":"?100\d\b/);
  expect(text, label).not.toContain("user_id");
}
