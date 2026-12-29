/**
 * Yanıtların boyu. Her yanıt sohbetin bağlamına girer; claude.ai yaklaşık 150.000 karakterden uzununu keser.
 * Tablo docs/yanit-boyu.md'ye yazılır: bir değişiklik yanıtları büyütürse test düşer ve fark git'te görünür.
 * Bilerek yapıldıysa tablo `pnpm vitest run tests/tools/size.test.ts -u` ile yenilenir.
 */
import type { Client } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { SEED_NUTRIENTS } from "../../src/server/db/seed.ts";
import { createEntries, deleteEntry } from "../../src/server/services/entries.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { logWater } from "../../src/server/services/water.ts";
import { withoutWater } from "../../src/server/services/water-nutrient.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS, THREE_ENTRIES } from "../services/helpers.ts";
import { newId, startTools } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const LIMIT = 100_000;
const manual = { actor: "manual" as const };

/** İstemciye giden sonucun tamamı: metin ve yapı birlikte. */
async function sizeOf(client: Client, name: string, args: object = {}, { isError = false } = {}) {
  const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
  expect(result.isError === true, `${name}: ${JSON.stringify(result.content).slice(0, 500)}`).toBe(isError);
  return JSON.stringify(result).length;
}

const day = (index: number) => new Date(Date.UTC(2026, 8, 1 + index)).toISOString().slice(0, 10);
/** Tırnak, metin kopyasında üç karakterle kaçışlandığı için en pahalı harftir. */
const quotes = (length: number) => '"'.repeat(length);
const KEYS = SEED_NUTRIENTS.map(({ key }) => key);
const allNutrients = (amount: number) => Object.fromEntries(withoutWater(SEED_NUTRIENTS).map(({ key }) => [key, amount]));

/** Bütün alanları dolu ve sonuna kadar uzun kayıt. */
const hugeEntry = (over: object = {}) =>
  freeEntry({
    eaten_at: "2026-12-19T13:30:00+03:00",
    name: quotes(200),
    quantity_text: quotes(200),
    note: quotes(1000),
    grams: 99999.99,
    nutrients: allNutrients(88888.88),
    ...over,
  });
const hugeFood = (name = quotes(200)) => ({
  name,
  brand: quotes(200),
  aliases: Array.from({ length: 30 }, () => quotes(200)),
  edible_ratio: 0.123456,
  default_portion_g: 999.99,
  source: "general_estimate" as const,
  nutrients_per_100g: allNutrients(88.88),
});
const hugeTargets = (from: number) =>
  KEYS.map((key) => ({ nutrient_key: key, amount: 12345.67, type: "max" as const, valid_from: day(from) }));

async function typicalSizes() {
  const { client, me } = await startTools();
  await saveFood(me, manual, PUMPKIN_SEEDS);
  await saveFood(me, manual, { ...PUMPKIN_SEEDS, name: "Ekmek", edible_ratio: null });
  await createEntries(me, manual, { entries: [...THREE_ENTRIES, freeEntry({ eaten_at: "2026-12-18" })] });
  await logWater(me, manual, { drinks: Array.from({ length: 5 }, () => ({ amount_ml: 250 })) });
  const size = (name: string, args?: object) => sizeOf(client, name, args);
  const energy = { nutrient_key: "energy", amount: 2200, type: "min", valid_from: "2026-12-19" };
  return {
    get_meta: ["", await size("get_meta")],
    search_foods: ["bir sonuç", await size("search_foods", { query: "çekirdek" })],
    upsert_foods: ["yeni yiyecek", await size("upsert_foods", { ...newId(), foods: [{ ...PUMPKIN_SEEDS, name: "Badem" }] })],
    log_entries: ["üç kayıt", await size("log_entries", { ...newId(), entries: [libraryEntry(), freeEntry(), freeEntry()] })],
    update_entries: ["bir kayıtta gram değişir", await size("update_entries", { ...newId(), entries: [{ id: 5, grams: 60 }] })],
    delete_entry: ["", await size("delete_entry", { ...newId(), id: 5 })],
    restore_entry: ["", await size("restore_entry", { ...newId(), id: 5 })],
    list_entries: ["bugün, 6 kayıt", await size("list_entries", { date_from: "2026-12-19", date_to: "2026-12-19" })],
    log_water: ["bir bardak, 6 kayıtlı gün", await size("log_water", { ...newId(), drinks: [{ amount_ml: 250 }] })],
    get_summary: ["bugün", await size("get_summary")],
    get_targets: ["", await size("get_targets")],
    set_targets: ["bir hedef", await size("set_targets", { ...newId(), targets: [energy] })],
    update_profile: ["kilo", await size("update_profile", { ...newId(), weight_kg: 80 })],
    get_profile: ["eksik profil", await size("get_profile")],
  } as const;
}

async function worstSizes() {
  const { client, me } = await startTools();
  const size = (name: string, args?: object) => sizeOf(client, name, args);
  for (let index = 0; index < 60; index++) await saveFood(me, manual, hugeFood());
  // Ay içinde her hedef değişir, her gün 200 kayıtlık sayfayı dolduracak kadar kayıt vardır.
  await setTargets(me, manual, { targets: hugeTargets(0) });
  await setTargets(me, manual, { targets: hugeTargets(95) });
  for (let index = 0; index < 2; index++) {
    await createEntries(me, manual, { entries: Array.from({ length: 100 }, () => hugeEntry()) });
  }
  await deleteEntry(me, manual, { id: 1 });
  // On uzun ad üç gündür yeniyor: kayıt yanıtına en çok sayıda öneri de girer.
  const longName = (index: number) => `${index % 10} ${quotes(190)}`;
  await createEntries(me, manual, {
    entries: Array.from({ length: 30 }, (_, index) => hugeEntry({ name: longName(index), eaten_at: `${day(100 + (index % 3))}T13:30:00+03:00` })),
  });
  const spread = Array.from({ length: 100 }, (_, index) => hugeEntry({ name: longName(index), eaten_at: `${day(index)}T13:30:00+03:00` }));
  const changes = Array.from({ length: 5 }, (_, index) => hugeTargets(100 + index)).flat().slice(0, 100);
  const drinkDays = Array.from({ length: 40 }, (_, index) => index);
  await me.db.$client.query(
    `insert into water (user_id, day, drunk_at, amount_ml, created_by)
     select $1, date '2025-07-28' + d, '2025-07-28T10:00:00+03:00', 5000, 'claude' from generate_series(0, 39) d, generate_series(1, 60) order by d`,
    [me.userId],
  );
  const body = { birth_year: 1996, sex: "female", height_cm: 165.55, weight_kg: 60.55, activity_level: "very_active", goal: "maintain" };
  return {
    get_meta: ["", await size("get_meta")],
    search_foods: [
      "200'lük sayfa, 30 uzun eş ad, bütün besinler",
      await size("search_foods", { limit: 200, include_nutrients: true }),
    ],
    upsert_foods: [
      "50 yiyecek, bütün besinler, 60 aynı adlı yiyecek",
      await size("upsert_foods", { ...newId(), foods: Array.from({ length: 50 }, () => ({ ...hugeFood(), nutrients_per_100g: allNutrients(88888.88) })) }),
    ],
    log_entries: ["100 kayıt, 100 ayrı gün, hepsi uyarılı", await size("log_entries", { ...newId(), entries: spread })],
    update_entries: [
      "100 kayıt 100 ayrı güne, bütün besinler, hepsi uyarılı",
      await size("update_entries", {
        ...newId(),
        entries: spread.map(({ eaten_at }, index) => ({ id: index + 2, eaten_at, name: quotes(200), nutrients: allNutrients(99999.99) })),
      }),
    ],
    delete_entry: ["bütün sınırlar aşılmış gün", await size("delete_entry", { ...newId(), id: 3 })],
    restore_entry: ["aynı", await size("restore_entry", { ...newId(), id: 3 })],
    list_entries: [
      "200'lük sayfa, uzun notlar, bütün besinler",
      await size("list_entries", { limit: 200, include_nutrients: true, include_deleted: true }),
    ],
    log_water: [
      "20 ekleme ve 20 silme 40 ayrı günde, günler dolu, hepsi uyarılı",
      await size("log_water", { ...newId(), drinks: drinkDays.slice(20).map((index) => ({ amount_ml: 5000, day: day(index - 400) })), remove: drinkDays.slice(0, 20).map((index) => index * 60 + 1) }),
    ],
    get_summary: ["ay, her hedef değişmiş", await size("get_summary", { period: "month" })],
    get_targets: ["24 hedef", await size("get_targets")],
    set_targets: ["100 hedef", await size("set_targets", { ...newId(), targets: changes })],
    update_profile: ["dolu profil", await size("update_profile", { ...newId(), ...body })],
    get_profile: ["dolu profil", await size("get_profile")],
  } as const;
}

test("hiçbir yanıt 100.000 karakteri geçmez; boy tablosu docs/yanit-boyu.md ile aynı", async () => {
  const [typical, worst] = await Promise.all([typicalSizes(), worstSizes()]);
  const { client } = await startTools();
  const list = JSON.stringify((await client.listTools()).tools).length;
  const wrong = Array.from({ length: 100 }, () => ({ [quotes(1000)]: quotes(1000), meal: quotes(1000) }));
  const error = await sizeOf(client, "log_entries", { ...newId(), entries: wrong }, { isError: true });
  expect(KEYS.length).toBe(24);

  const names = Object.keys(typical) as (keyof typeof typical)[];
  for (const name of names) {
    expect(worst[name][1], name).toBeLessThan(LIMIT);
    // Gündelik yanıtlar kısa kalmalı: günde on yazma bağlamı doldurmasın.
    expect(typical[name][1], name).toBeLessThan(6000);
  }
  expect(error).toBeLessThan(LIMIT);
  // Her sohbette yüklenir.
  expect(list).toBeLessThan(43_000);

  // Yüzlüğe yuvarlanır ki birkaç harflik değişiklik tabloyu bozmasın.
  const rounded = (size: number) => (Math.ceil(size / 100) * 100).toLocaleString("tr-TR");
  const cell = ([what, size]: readonly [string, number]) => (what ? `${rounded(size)} (${what})` : rounded(size));
  const table = [
    "# Yanıt boyu",
    "",
    "Bu dosyayı `tests/tools/size.test.ts` üretir, elle düzenlenmez. Yenilemek için:",
    "`pnpm vitest run tests/tools/size.test.ts -u`.",
    "",
    "Karakter sayısı, yüzlüğe yukarı yuvarlanmış. İstemciye giden sonucun tamamıdır: aynı veri metin ve yapı",
    "olarak iki kez gider. En kötü durumlarda adlar ve notlar, kaçışlanınca en çok yer tutan karakterle doludur.",
    "",
    "| Araç | Tipik | En kötü |",
    "|---|---|---|",
    ...names.map((name) => `| \`${name}\` | ${cell(typical[name])} | ${cell(worst[name])} |`),
    `| Hata yanıtı | | ${cell(["100 kayıt, 200'den çok sorun", error])} |`,
    `| \`tools/list\` | ${rounded(list)} | aynı |`,
    "",
  ].join("\n");
  await expect(table).toMatchFileSnapshot("../../docs/yanit-boyu.md");
}, 60_000);
