import { describe, expect, test } from "vitest";
import type { UserDb } from "../../src/server/db/user.ts";
import { openTestUser } from "../database.ts";
import { entries, nutrients } from "../../src/server/db/nutrition-schema.ts";
import { createEntries } from "../../src/server/services/entries.ts";
import { createFood, updateFood } from "../../src/server/services/foods.ts";
import { listChanges } from "../../src/server/services/history.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { getSummary } from "../../src/server/services/summary.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { entriesById, errorOf, freeEntry, libraryEntry, problemsOf, PUMPKIN_SEEDS } from "./helpers.ts";

const claude = { actor: "claude" as const };
const countEntries = async (me: UserDb) => (await me.db.select().from(entries)).length;

describe("serbest kayıt", () => {
  test("bütün alanlarıyla saklanır; null besin boş kalır, sıfır yazılır", async () => {
    const me = await openTestUser();
    const { entries: created } = await createEntries(me, claude, {
      entries: [
        freeEntry({
          eaten_at: "2026-12-19T13:30:00+03:00",
          grams: 250,
          quantity_text: "1 kâse",
          note: "ev yapımı",
          nutrients: { energy: 180, vitamin_c: 0, iron: null },
        }),
      ],
    });
    const stored = {
      id: 1,
      day: "2026-12-19",
      eaten_at: "2026-12-19T13:30:00+03:00",
      meal: "lunch",
      name: "Mercimek çorbası",
      food_id: null,
      grams: 250,
      grams_basis: "eaten",
      edible_grams: 250,
      edible_ratio: null,
      quantity_text: "1 kâse",
      source: "general_estimate",
      confidence: "medium",
      note: "ev yapımı",
      created_by: "claude",
      deleted_at: null,
      nutrients: { energy: 180, vitamin_c: 0 },
    };
    expect(created).toEqual([{ ...stored, precise_nutrients: stored.nutrients }]);
    expect((await listChanges(me)).changes).toMatchObject([
      { entity: "entry", entity_id: "1", action: "create", actor: "claude", before: null, after: stored },
    ]);
  });

  test("giren taraf çağırandan gelir, girdiyle değiştirilemez", async () => {
    const me = await openTestUser();
    expect((await createEntries(me, { actor: "manual" }, { entries: [freeEntry()] })).entries[0]?.created_by).toBe("manual");
    const forged = { entries: [freeEntry({ created_by: "manual" })] };
    expect((await problemsOf(() => createEntries(me, claude, forged)))[0]?.field).toBe("created_by");
  });
});

describe("kaydın günü", () => {
  const dayOfEntry = async (me: UserDb, eaten_at: string) =>
    (await createEntries(me, claude, { entries: [freeEntry({ eaten_at })] })).entries[0]?.day;

  test.each([
    ["03:30 önceki güne", "2026-12-20T03:30:00+03:00", "2026-12-19"],
    ["04:30 o güne", "2026-12-20T04:30:00+03:00", "2026-12-20"],
    ["UTC ile gelen aynı an", "2026-12-20T00:30:00Z", "2026-12-19"],
    ["saniyesiz", "2026-12-20T04:30+03:00", "2026-12-20"],
    ["yalnızca tarih", "2026-12-20", "2026-12-20"],
  ])("%s", async (_name, eaten_at, day) => {
    expect(await dayOfEntry(await openTestUser(), eaten_at)).toBe(day);
  });

  test("gün sınırı ve saat dilimi değişince eski kayıt gün değiştirmez, yenisi yeni ayarı kullanır", async () => {
    const me = await openTestUser();
    const eaten_at = "2026-12-20T04:30:00+03:00";
    expect(await dayOfEntry(me, eaten_at)).toBe("2026-12-20");
    await updateProfile(me, claude, { day_start: "05:00", time_zone: "Europe/London" });
    expect((await entriesById(me, [1]))[0]?.day).toBe("2026-12-20");
    expect(await dayOfEntry(me, eaten_at)).toBe("2026-12-19");
  });

  test.each(["2026-12-20T04:30:00", "20.12.2026", "2026-13-01", "dün"])("belirsiz zaman reddedilir: %s", async (eaten_at) => {
    const me = await openTestUser();
    expect(await problemsOf(() => dayOfEntry(me, eaten_at))).toMatchObject([
      { position: 1, field: "eaten_at", expected: expect.stringContaining("saat dilimli ISO 8601") },
    ]);
  });
});

describe("tarih aralığı", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  const log = async (eaten_at: string) => {
    const me = await openTestUser();
    const run = () => createEntries(me, { ...claude, now }, { entries: [freeEntry(), freeEntry({ eaten_at })] });
    return { me, run };
  };

  test.each([
    "9999-12-31T23:00:00-12:00",
    "2206-12-19",
    "2206-12-19T13:00:00+03:00",
    "2027-12-20",
    "0001-01-01",
    "0001-01-01T00:00:00+14:00",
    "0026-12-19T13:00:00+03:00",
    "1999-12-31",
  ])("%s reddedilir, hata kaydın sırasını ve alanını söyler", async (eaten_at) => {
    const { me, run } = await log(eaten_at);
    const expected = "2000-01-01 ile 2027-12-19 arasında bir gün olmalı";
    const message = `2. kayıt: eaten_at ${expected}, gelen: "${eaten_at}"`;
    expect(await problemsOf(run)).toEqual([{ position: 2, field: "eaten_at", received: eaten_at, expected, message }]);
    expect(await countEntries(me)).toBe(0);
  });

  test.each([
    ["2027-12-19", ["future_day"]],
    ["2026-06-19", []],
    ["2026-06-18", ["old_day"]],
    ["2000-01-01", ["old_day"]],
  ])("%s yazılır, uyarılar: %j", async (eaten_at, codes) => {
    expect((await (await log(eaten_at)).run()).warnings.map(({ code, position }) => [code, position])).toEqual(codes.map((code) => [code, 2]));
  });
});

describe("toplu yazma", () => {
  test("20 kayıt tek çağrıda yazılır, verilen sırayla döner", async () => {
    const me = await openTestUser();
    const list = Array.from({ length: 20 }, (_, index) => freeEntry({ name: `Kayıt ${index + 1}` }));
    const { entries: created } = await createEntries(me, claude, { entries: list });
    expect(created.map((entry) => entry.name)).toEqual(list.map((entry) => entry.name));
    expect(await countEntries(me)).toBe(20);
  });

  test.each([
    ["negatif gram", { grams: -5 }, "2. kayıt: grams pozitif sayı olmalı, gelen: -5"],
    [
      "negatif besin",
      { nutrients: { energy: 10, sodium: -1 } },
      "2. kayıt: nutrients.sodium sıfır ya da pozitif sayı olmalı (bilinmiyorsa null), gelen: -1",
    ],
    ["metin olarak besin", { nutrients: { energy: "10" } }, /^2\. kayıt: nutrients\.energy sıfır ya da pozitif/],
    ["bilinmeyen besin", { nutrients: { kalori: 10 } }, /^2\. kayıt: nutrients\.kalori bilinmeyen besin; .*energy, protein/],
    ["boş besin listesi", { nutrients: { energy: null } }, /^2\. kayıt: nutrients en az bir besinin/],
    ["Türkçe öğün", { meal: "öğle" }, /^2\. kayıt: meal şunlardan biri olmalı: breakfast, lunch/],
    ["kaynaksız", { source: undefined }, /^2\. kayıt: source şunlardan biri olmalı: .*gelen: yok$/],
  ])("üç kayıttan ikincisi geçersizse hiçbiri yazılmaz: %s", async (_name, over, message) => {
    const me = await openTestUser();
    const input = { entries: [freeEntry(), freeEntry(over), freeEntry()] };
    const error = await errorOf(() => createEntries(me, claude, input));
    expect(error.code).toBe("invalid_input");
    expect(error.problems.map((item) => item.message)).toEqual([
      typeof message === "string" ? message : expect.stringMatching(message),
    ]);
    expect(await countEntries(me)).toBe(0);
    expect((await listChanges(me)).changes).toEqual([]);
  });

  test("boş liste reddedilir", async () => {
    expect((await problemsOf(async () => createEntries(await openTestUser(), claude, { entries: [] })))[0]).toMatchObject({
      position: null,
      field: "entries",
    });
  });

  test("aynı client_request_id ikinci kez kayıt açmaz ve ilk sonucu döndürür", async () => {
    const me = await openTestUser();
    const context = { ...claude, client_request_id: "ogle-1" };
    const first = await createEntries(me, context, { entries: [freeEntry()] });
    expect(await createEntries(me, context, { entries: [freeEntry()] })).toEqual(first);
    expect(await countEntries(me)).toBe(1);
    expect((await errorOf(() => createEntries(me, context, { entries: [freeEntry({ grams: 5 })] }))).code).toBe("conflict");
    expect(await countEntries(me)).toBe(1);
  });
});

describe("kütüphaneden kayıt", () => {
  const withFood = async () => {
    const me = await openTestUser();
    await createFood(me, claude, PUMPKIN_SEEDS);
    return me;
  };

  test("besinleri sunucu hesaplar, adı ve değerleri yiyecekten kopyalar", async () => {
    const me = await withFood();
    const { entries: created } = await createEntries(me, claude, { entries: [libraryEntry({ grams: 30 })] });
    expect(created[0]).toMatchObject({
      food_id: 1,
      name: "Kabak çekirdeği",
      grams: 30,
      grams_basis: "eaten",
      edible_grams: 30,
      edible_ratio: 0.7,
      // Yanıt besinin kendi ondalığıyla; saklanan değer tam hassasiyetle.
      nutrients: { energy: 172, protein: 9, fat: 15, magnesium: 165, sodium: 5 },
    });
    expect((await entriesById(me, [1]))[0]?.nutrients).toMatchObject({ energy: 172.2, fat: 14.7, sodium: 5.4 });
  });

  test("yiyecek güncellenince eski kayıt değişmez", async () => {
    const me = await withFood();
    await createEntries(me, claude, { entries: [libraryEntry()] });
    const before = await entriesById(me, [1]);
    await updateFood(me, claude, { id: 1, name: "Başka ad", edible_ratio: 0.5, nutrients_per_100g: { energy: 1, iron: 9 } });
    expect(await entriesById(me, [1])).toEqual(before);
    expect((await createEntries(me, claude, { entries: [libraryEntry()] })).entries[0]?.name).toBe("Başka ad");
  });

  test.each([
    ["iki biçim birden", { name: "Çekirdek", nutrients: { energy: 5 } }, ["name", "nutrients"]],
    ["kütüphaneden ama gramsız", { grams: undefined }, ["grams"]],
    ["hem gram hem porsiyon", { portions: 1 }, ["portions"]],
    ["kabuklu porsiyon", { grams: undefined, portions: 1, grams_basis: "with_shell" }, ["grams_basis"]],
    ["sıfır porsiyon", { grams: undefined, portions: 0 }, ["portions"]],
    ["serbest kayıtta porsiyon", { food_id: undefined, grams: undefined, portions: 1, name: "Çorba", nutrients: { energy: 5 } }, ["portions"]],
    ["hiçbir biçim", { food_id: undefined }, ["food_id"]],
    ["serbest ama besinsiz", { food_id: undefined, name: "Çorba" }, ["nutrients"]],
    ["serbest ama adsız", { food_id: null, nutrients: { energy: 5 } }, ["name"]],
    ["olmayan yiyecek", { food_id: 99 }, ["food_id"]],
  ])("%s reddedilir", async (_name, over, fields) => {
    const me = await withFood();
    const problems = await problemsOf(() => createEntries(me, claude, { entries: [libraryEntry(), libraryEntry(over)] }));
    expect(problems.map(({ position, field }) => [position, field])).toEqual(fields.map((field) => [2, field]));
    expect(await countEntries(me)).toBe(0);
  });
});

describe("porsiyonla kayıt", () => {
  const NOODLE = { name: "Paket makarna", source: "label" as const, default_portion_g: 70, nutrients_per_100g: { energy: 450, protein: 9.1, sodium: 1700 } };
  const portions = (count: number, over: object = {}) => libraryEntry({ grams: undefined, portions: count, ...over });
  const withFood = async (over: object = {}) => {
    const me = await openTestUser();
    await createFood(me, claude, { ...NOODLE, ...over });
    return me;
  };

  test("2 porsiyon, 140 gramlık kaydın aynısını yazar; yarım porsiyon da olur", async () => {
    const me = await withFood();
    const { entries: written } = await createEntries(me, claude, { entries: [portions(2), libraryEntry({ grams: 140 }), portions(0.5, { grams_basis: "eaten" })] });
    const [byPortion, byGrams, half] = await entriesById(me, written.map(({ id }) => id));
    expect(byPortion).toEqual({ ...byGrams, id: byPortion!.id });
    expect(byPortion).toMatchObject({ grams: 140, grams_basis: "eaten", edible_grams: 140, nutrients: { energy: 630, sodium: 2380 } });
    expect(half).toMatchObject({ grams: 35, edible_grams: 35 });
  });

  test("yenebilir oranı olan yiyecekte de porsiyon yenen gramdır", async () => {
    const me = await withFood({ edible_ratio: 0.5 });
    expect((await createEntries(me, claude, { entries: [portions(1)] })).entries[0]).toMatchObject({ grams: 70, edible_grams: 70 });
  });

  test("porsiyonu tanımlı olmayan yiyecekte ne yapılacağı söylenir", async () => {
    const me = await withFood({ default_portion_g: null });
    expect(await problemsOf(() => createEntries(me, claude, { entries: [libraryEntry(), portions(1)] }))).toMatchObject([
      { position: 2, field: "portions", received: 1, expected: expect.stringMatching(/porsiyonu tanımlı değil: grams verilmeli ya da default_portion_g upsert_food/) },
    ]);
    expect(await countEntries(me)).toBe(0);
  });

  test.each([
    ["ağırlığı sınırı aşan", 70, 20_000],
    ["ağırlığı sıfıra inen", 1e-200, 1e-200],
    ["besinleri sınırı aşan", 1000, 1000],
  ])("%s porsiyon reddedilir, sorun porsiyondadır", async (_name, default_portion_g, count) => {
    const me = await withFood({ default_portion_g });
    expect(await problemsOf(() => createEntries(me, claude, { entries: [portions(count)] }))).toMatchObject([
      { position: 1, field: "portions", received: count, expected: expect.stringMatching(/^hesaplanan/) },
    ]);
  });

  test("porsiyon sonradan değişince eski kayıt değişmez, yenisi yeni porsiyonla yazılır", async () => {
    const me = await withFood();
    await createEntries(me, claude, { entries: [portions(1)] });
    const before = await entriesById(me, [1]);
    await updateFood(me, claude, { id: 1, default_portion_g: 80 });
    expect(await entriesById(me, [1])).toEqual(before);
    expect((await createEntries(me, claude, { entries: [portions(1)] })).entries[0]?.grams).toBe(80);
  });
});

describe("kabuklu tartım", () => {
  const log = async (food: object, entry: object) => {
    const me = await openTestUser();
    await createFood(me, claude, { ...PUMPKIN_SEEDS, ...food });
    return (await createEntries(me, claude, { entries: [libraryEntry(entry)] })).entries[0];
  };

  test("80 g kabuklu, 0,70 oranla 56 g üzerinden hesaplanır; iki gram da saklanır", async () => {
    expect(await log({}, { grams: 80, grams_basis: "with_shell" })).toMatchObject({
      grams: 80,
      grams_basis: "with_shell",
      edible_grams: 56,
      edible_ratio: 0.7,
      // 100 gramda 574 kcal ve 30 g protein; 56 gramda 321,44 ve 16,8, gösterilirken 321 ve 17.
      nutrients: { energy: 321, protein: 17, magnesium: 308 },
    });
  });

  test("80 g iç, oran olsa da 80 g üzerinden hesaplanır", async () => {
    expect(await log({}, { grams: 80, grams_basis: "eaten" })).toMatchObject({ edible_grams: 80, nutrients: { protein: 24 } });
  });

  test("oranı bilinmeyen yiyecekte tahmin yürütülmez", async () => {
    expect(await problemsOf(() => log({ edible_ratio: null }, { grams_basis: "with_shell" }))).toMatchObject([
      { position: 1, field: "grams_basis", expected: expect.stringContaining("edible_ratio") },
    ]);
  });

  test("serbest kayıtta kabuklu tartım olmaz", async () => {
    const me = await openTestUser();
    const entry = freeEntry({ grams: 80, grams_basis: "with_shell" });
    expect((await problemsOf(() => createEntries(me, claude, { entries: [entry] })))[0]?.field).toBe("grams_basis");
  });
});

test.each(["menemen", "", "x".repeat(500), {}, 5, null, []])("liste yerine gelen değer tek sorun döndürür: %j", async (entries) => {
  const me = await openTestUser();
  const problems = await problemsOf(() => createEntries(me, claude, { entries } as never));
  expect(problems).toMatchObject([
    { position: null, field: "entries", received: entries, expected: "1 ile 100 arasında kayıt içeren liste olmalı" },
  ]);
  expect(problems).toHaveLength(1);
});

describe("uyarılar", () => {
  const now = new Date("2026-12-19T12:00:00Z");
  const log = async (...list: object[]) => {
    const me = await openTestUser();
    const result = await createEntries(me, { ...claude, now }, { entries: list.map((over) => freeEntry(over)) });
    expect(await countEntries(me)).toBe(list.length);
    return result.warnings;
  };

  test("3000 kcal üstü tek kayıt yazılır ve uyarı döner", async () => {
    expect(await log({}, { nutrients: { energy: 3200 } })).toEqual([
      {
        code: "high_energy",
        position: 2,
        field: "nutrients.energy",
        received: 3200,
        message: "2. kayıt: tek kayıtta 3000 kcal üstü, gelen: 3200",
      },
    ]);
    expect(await log({ nutrients: { energy: 3000 } }, { nutrients: { protein: 500 } })).toEqual([]);
  });

  test("birimi karıştırılmış gibi duran miktar yazılır ve tek uyarıda döner", async () => {
    // Magnezyum mg yerine µg sanılmış (1000 kat), protein gram yerine mg.
    expect(await log({}, { nutrients: { magnesium: 308000, protein: 16800, sodium: 60 } })).toEqual([
      {
        code: "unusual_amount",
        position: 2,
        field: "nutrients",
        received: { protein: 16800, magnesium: 308000 },
        message:
          "2. kayıt: olağan dışı miktar, birimi denetlenmeli: " +
          "protein 16800 g (1000 gramdan ağır), magnesium 308000 mg (günlük hedef 400 mg)",
      },
    ]);
    expect(await log({ nutrients: { magnesium: 4000, sodium: 23000, protein: 1000, water: 1500 } })).toEqual([]);
    expect(await log({ nutrients: { magnesium: 4001 } })).toMatchObject([{ received: { magnesium: 4001 } }]);
  });

  test("besin, kaydın kendi gramından ağır olamaz", async () => {
    expect(await log({ grams: 100, nutrients: { carbs: 100, protein: 100.01 } })).toMatchObject([
      { received: { protein: 100.01 }, message: expect.stringContaining("protein 100.01 g (100 g yiyecekten ağır)") },
    ]);
  });

  test("gramı bilinen kayıt, o gramın taşıyabileceğinden çok kalori içeremez", async () => {
    expect(await log({ grams: 50, nutrients: { energy: 450 } }, { nutrients: { energy: 2000 } })).toEqual([]);
    // Gramı yazılmamış kayıtta yoğunluk da bilinmez; yalnızca kalorinin yüksekliği söylenir.
    expect(await log({ nutrients: { energy: 9500 } })).toMatchObject([{ code: "high_energy" }]);
    expect(await log({ grams: 50, nutrients: { energy: 451 } })).toEqual([
      {
        code: "unusual_amount",
        position: 1,
        field: "nutrients",
        received: { energy: 451 },
        message:
          "1. kayıt: olağan dışı miktar, birimi denetlenmeli: " +
          "energy 451 kcal (50 g yiyecekte en çok 450 kcal olabilir)",
      },
    ]);
  });

  test("eşik veriden gelir: sonradan eklenen besinde ve o günün hedefiyle çalışır", async () => {
    const me = await openTestUser();
    await me.db.insert(nutrients).values({ key: "iodine", name: "İyot", unit: "mcg", group: "mineral" });
    const entry = { entries: [freeEntry({ nutrients: { iodine: 1600 } })] };
    expect((await createEntries(me, { ...claude, now }, entry)).warnings).toEqual([]);
    const target = { nutrient_key: "iodine", amount: 150, type: "min" as const, valid_from: "2026-12-19" };
    await setTargets(me, claude, { targets: [target] });
    expect((await createEntries(me, { ...claude, now }, entry)).warnings).toMatchObject([{ received: { iodine: 1600 } }]);
    const earlier = { entries: [freeEntry({ eaten_at: "2026-12-18", nutrients: { iodine: 1600 } })] };
    expect((await createEntries(me, { ...claude, now }, earlier)).warnings).toEqual([]);
  });

  test.each([
    [{ nutrients: { energy: 1e300 } }, "nutrients.energy"],
    [{ nutrients: { energy: 1_000_001 } }, "nutrients.energy"],
    [{ grams: 1e308 }, "grams"],
  ])("anlamsız büyüklükteki sayı reddedilir: %j", async (over, field) => {
    const me = await openTestUser();
    const problems = await problemsOf(() => createEntries(me, claude, { entries: [freeEntry(), freeEntry(over)] }));
    expect(problems).toMatchObject([{ position: 2, field, expected: "en fazla 1000000 olmalı" }]);
    expect(await countEntries(me)).toBe(0);
  });

  test("gramdan hesaplanan değer de sınırı aşamaz", async () => {
    const me = await openTestUser();
    await createFood(me, claude, { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 900 } });
    const problems = await problemsOf(() => createEntries(me, claude, { entries: [libraryEntry({ grams: 1_000_000 })] }));
    expect(problems).toMatchObject([{ position: 1, field: "grams", expected: expect.stringContaining("(energy)") }]);
  });

  test("ileri tarihli kayıt yazılır ve uyarı döner", async () => {
    expect(await log({ eaten_at: "2026-12-20" }, { eaten_at: "2026-12-19" })).toMatchObject([
      { code: "future_day", position: 1, field: "eaten_at", received: "2026-12-20" },
    ]);
  });
});

describe("yazma sonrası özet", () => {
  test("etkilenen her günün güncel özeti döner, önceki kayıtları da kapsar", async () => {
    const me = await openTestUser();
    await createEntries(me, claude, { entries: [freeEntry({ eaten_at: "2026-12-18", nutrients: { energy: 100 } })] });
    const { day_summaries } = await createEntries(me, claude, {
      entries: [freeEntry(), freeEntry({ eaten_at: "2026-12-18", nutrients: { energy: 50 } }), freeEntry()],
    });
    expect(day_summaries.map((summary) => [summary.date_from, summary.entry_count])).toEqual([
      ["2026-12-18", 2],
      ["2026-12-19", 2],
    ]);
    expect(day_summaries[0]?.nutrients[0]).toMatchObject({ key: "energy", total: 150 });
    expect(day_summaries[1]).toEqual(await getSummary(me, { date: "2026-12-19" }));
  });
});
