/**
 * İndirilen dosya hiçbir şeyi unutmaz: sahibi olan her tablo ve her sütunu ya dosyadadır ya da neden girmediği burada yazar.
 * Tablolar şemadan okunur; yeni tablo ya da sütun, yeri söylenmeden bu testten geçmez.
 */
import { getTableName, is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import * as auth from "../../src/server/db/auth-schema.ts";
import { exportData } from "../../src/server/services/export.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { openTestDatabase, openTestUser, TABLES } from "../database.ts";
import { addNeighbor } from "../neighbor.ts";
import { freeEntry } from "./helpers.ts";

/** Sütunun dosyadaki yeri; `[]` listenin her satırı. */
const IN_FILE: Record<string, Record<string, string>> = {
  consents: {
    consent_version: "consents[].consent_version",
    notice_version: "consents[].notice_version",
    given_at: "consents[].given_at",
  },
  connections: { last_used_at: "connections[].last_used_at" },
  profile: {
    birth_year: "profile.birth_year",
    sex: "profile.sex",
    height_cm: "profile.height_cm",
    weight_kg: "profile.weight_kg",
    activity_level: "profile.activity_level",
    goal: "profile.goal",
    time_zone: "profile.time_zone",
    day_start: "profile.day_start",
  },
  targets: {
    nutrient_key: "targets[].nutrient_key",
    amount: "targets[].amount",
    type: "targets[].type",
    valid_from: "targets[].valid_from",
  },
  foods: {
    id: "foods[].id",
    name: "foods[].name",
    brand: "foods[].brand",
    aliases: "foods[].aliases",
    edible_ratio: "foods[].edible_ratio",
    default_portion_g: "foods[].default_portion_g",
    source: "foods[].source",
    verified: "foods[].verified", deleted_at: "foods[].deleted_at",
  },
  food_nutrients: { nutrient_key: "foods[].nutrients_per_100g.energy", amount: "foods[].nutrients_per_100g.energy" },
  entries: {
    id: "entries[].id",
    day: "entries[].day",
    eaten_at: "entries[].eaten_at",
    meal: "entries[].meal",
    name: "entries[].name",
    food_id: "entries[].food_id",
    grams: "entries[].grams",
    grams_basis: "entries[].grams_basis",
    edible_grams: "entries[].edible_grams",
    edible_ratio: "entries[].edible_ratio",
    quantity_text: "entries[].quantity_text",
    source: "entries[].source",
    confidence: "entries[].confidence",
    note: "entries[].note",
    created_by: "entries[].created_by",
    deleted_at: "entries[].deleted_at",
  },
  entry_nutrients: { nutrient_key: "entries[].nutrients.energy", amount: "entries[].nutrients.energy" },
  water: {
    id: "water[].id",
    day: "water[].day",
    drunk_at: "water[].drunk_at",
    amount_ml: "water[].amount_ml",
    created_by: "water[].created_by",
    deleted_at: "water[].deleted_at",
  },
  audit_log: {
    at: "history[].at",
    actor: "history[].actor",
    entity: "history[].entity",
    action: "history[].action",
    before: "history[].changed",
    after: "history[].values",
  },
};

/** Dosyaya girmiyor, çünkü… */
const LEFT_OUT: Record<string, string> = {
  "profile.first_run_step": "ilk açılışta hangi sayfada kalındığı; beslenme bilgisi değildir",
  "connections.consent_id": "iznin kütüphanedeki numarası; uygulamanın adı dosyadadır",
  "targets.id": "yalnızca veritabanının işine yarar",
  "food_nutrients.food_id": "değerler yiyeceğin satırındadır",
  "entry_nutrients.entry_id": "değerler kaydın satırındadır",
  "audit_log.id": "yalnızca sayfalamanın işine yarar",
  "audit_log.entity_id": "satırda adı yazar (subject)",
  client_requests: "yinelenen isteği tanımak içindir, 30 günde silinir; içeriği geçmişte vardır",
  session: "açık oturumların anahtarı: dosyayı ele geçiren hesaba girebilirdi",
  account: "parolanın özeti: dosyayı ele geçiren parolayı deneyerek bulabilirdi",
  oauth_client: "bağlanan uygulamanın kaydı, kişiye bağlanmaz",
  oauth_refresh_token: "Claude'un anahtarı: dosyayı ele geçiren veriyi okuyabilirdi",
  oauth_access_token: "Claude'un anahtarı: dosyayı ele geçiren veriyi okuyabilirdi",
  oauth_consent: "iznin kütüphanedeki satırı; hangi uygulamaya verildiği connections listesindedir",
};

const authTables = Object.values(auth).flatMap((value: unknown) => (is(value, PgTable) ? [getTableConfig(value)] : []));
const ALL = [...TABLES, ...authTables];
const isOwned = ({ columns }: (typeof ALL)[number]) => columns.some(({ name }) => name === "user_id");
const OWNED = ALL.filter(isOwned).map(({ name }) => name);
/** Sahibi olan tablolar ve satırları onlara bağlı olanlar. */
const PERSONAL = ALL.filter((table) => isOwned(table) || table.foreignKeys.some((key) => TABLES.some(({ name }) => name === getTableName(key.reference().foreignTable) && OWNED.includes(name))));

/** Yoldaki değer hiçbir satırda yoksa `undefined`. */
function valueAt(data: unknown, path: string): unknown {
  let rows: any[] = [data];
  for (const step of path.split(".")) {
    const list = step.endsWith("[]");
    rows = rows.map((row) => row?.[list ? step.slice(0, -2) : step]).flatMap((value) => (list ? (value ?? []) : [value]));
  }
  return rows.find((value) => value !== undefined);
}

test("sahibi olan her tablo ve sütun ya indirilen dosyadadır ya da neden girmediği yazılıdır", async () => {
  const { parts } = await exportData(await addNeighbor(await openTestDatabase()));
  const data = JSON.parse(Buffer.concat(parts).toString()) as unknown;
  const seen = new Set<string>();
  for (const { name: table, columns } of PERSONAL) {
    seen.add(table);
    if (table in LEFT_OUT) continue;
    for (const { name: column } of columns) {
      const label = `${table}.${column}`;
      if (column === "user_id") continue;
      seen.add(label);
      if (label in LEFT_OUT) continue;
      const path = IN_FILE[table]?.[column];
      expect(path, `${label} indirilen dosyada mı? Yeri IN_FILE'a, girmiyorsa nedeni LEFT_OUT'a yazılmalı`).toBeDefined();
      expect(valueAt(data, path!), `${label}, dosyada ${path} yerinde yok`).toBeDefined();
    }
  }
  // Şemadan kalkan tablo ya da sütun listelerde de kalmaz.
  const listed = [...Object.keys(LEFT_OUT), ...Object.entries(IN_FILE).flatMap(([table, columns]) => Object.keys(columns).map((column) => `${table}.${column}`))];
  expect(listed.filter((label) => !seen.has(label))).toEqual([]);
});

test("kaydın değerleri dosyada sitedeki listelerden ince durur, notlar bunu söyler", async () => {
  const me = await openTestUser();
  await createEntries(me, { actor: "manual" }, { entries: [freeEntry({ nutrients: { energy: 412.5678, fiber: 2.3 } })] });
  const { parts } = await exportData(me);
  const data = JSON.parse(Buffer.concat(parts).toString()) as any;
  expect(data.entries[0].nutrients).toMatchObject({ energy: 412.57, fiber: 2.3, protein: null });
  expect(data.entries[0]).not.toHaveProperty("precise_nutrients");
  expect(data.notes.join(" ")).toContain("iki ondalık hane ince");
  expect(data.format_version).toBe(1);
});
