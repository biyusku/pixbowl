/** Hesap: kimin oturumu açık, verisinin kopyası ve silinmesi. */
import { expect, test } from "vitest";
import { createEntries, deleteEntry, updateEntry } from "../../src/server/services/entries.ts";
import { updateProfile } from "../../src/server/services/profile.ts";
import { setTargets } from "../../src/server/services/targets.ts";
import { logWater } from "../../src/server/services/water.ts";
import { ME } from "../database.ts";
import { addNeighbor, expectNoTrace } from "../neighbor.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";
import { saveFood } from "../foods.ts";

const claude = (client_request_id?: string) => ({ actor: "claude" as const, client_request_id });

test("oturumu açık kişinin e-postası; başka hiçbir alan verilmez", async () => {
  const { call } = await startSite();
  const { status, data } = await call("GET", "/api/account");
  expect([status, data]).toEqual([200, { email: "ben@ornek.test" }]);
});

/** Bilinmeyeni null olan değerlerden yalnızca bilinenler: sitenin uçları bilinmeyeni hiç yazmaz. */
const known = (values: Record<string, number | null>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));

test("indirilen dosyadaki her sayı sitenin aldığıyla aynıdır; silinen kayıt işaretli, bilinmeyen değer null", async () => {
  const { me, call } = await startSite();
  await saveFood(me, claude(), { ...PUMPKIN_SEEDS, nutrients_per_100g: { energy: 574, protein: 30.123456, sodium: 0 } });
  await createEntries(me, claude("gizli-istek"), {
    entries: [
      libraryEntry({ grams: 33.3333, grams_basis: "with_shell" }),
      freeEntry({ eaten_at: "2026-12-18T13:30:00+03:00", nutrients: { energy: 180.5555, caffeine: 0 } }),
      freeEntry({ name: "Yanlış" }),
    ],
  });
  await updateEntry(me, claude(), { id: 2, note: "evde" });
  await deleteEntry(me, claude(), { id: 3 });
  // Kaldırılmış ve ileri tarihli hedef de verinin parçasıdır.
  await setTargets(me, claude(), {
    targets: [
      { nutrient_key: "iron", amount: 18, type: "min", valid_from: "2026-12-10" },
      { nutrient_key: "iron", amount: null, type: "min", valid_from: "2026-12-19" },
      { nutrient_key: "protein", amount: 112.5, type: "min", valid_from: "2027-01-01" },
    ],
  });
  await logWater(me, claude(), { drinks: [{ amount_ml: 250 }, { amount_ml: 330, day: "2026-12-19" }] });
  await updateProfile(me, claude(), { weight_kg: 76.4 });

  const { status, headers, data } = await call("GET", "/api/export");
  expect(status).toBe(200);
  expect(headers.get("content-type")).toBe("application/json; charset=UTF-8");
  expect(headers.get("content-disposition")).toBe('attachment; filename="beslenme-2026-12-19.json"');
  expect(headers.get("cache-control")).toBe("no-store");
  expect(Object.keys(data)).toEqual([
    "format_version", "exported_at", "day", "notes", "units", "nutrients", "profile", "consents", "connections", "targets", "foods", "entries", "water", "history",
  ]);
  expect(data).toMatchObject({ format_version: 1, exported_at: "2026-12-19T12:00:00.000Z", units: { grams: "g", weight_kg: "kg" } });

  const read = async (path: string) => (await call("GET", path)).data;
  const byId = (rows: { id: number }[]) => rows.toSorted((a, b) => a.id - b.id);
  const meta = await read("/api/meta");
  expect(data.nutrients).toEqual(meta.nutrients.map(({ key, name, unit }: any) => ({ key, name, unit })));
  expect(data.profile).toEqual((await read("/api/profile")).profile);
  expect(byId(data.entries.map((entry: any) => ({ ...entry, nutrients: known(entry.nutrients) })))).toEqual(
    byId((await read("/api/entries?include_deleted=true")).entries.map(({ precise_nutrients, ...entry }: any) => ({ ...entry, nutrients: precise_nutrients }))),
  );
  expect(data.foods.map((food: any) => ({ ...food, nutrients_per_100g: known(food.nutrients_per_100g) }))).toEqual((await read("/api/foods")).foods);
  expect(data.water).toEqual((await read("/api/summary")).water.drinks);
  expect(data.water.map(({ amount_ml }: any) => amount_ml)).toEqual([250, 330]);
  expect(data.history).toEqual((await read("/api/changes?limit=200")).changes.map(({ id: _id, ...change }: any) => change));
  for (const { key } of data.nutrients) {
    const rows = data.targets.filter((row: any) => row.nutrient_key === key).map(({ nutrient_key: _key, ...row }: any) => row);
    expect(rows.reverse(), key).toEqual((await read(`/api/targets/${key}/history`)).history.map(({ state: _state, ...row }: any) => row));
  }

  // Sayılar birbirine eşit çıksa da hiçbiri boş olmasın.
  expect(data.entries.map(({ id, deleted_at }: any) => [id, deleted_at])).toEqual([[2, null], [1, null], [3, "2026-12-19T12:00:00.000Z"]]);
  expect(data.entries[0].nutrients).toMatchObject({ energy: 180.56, caffeine: 0, protein: null, iron: null });
  expect(data.foods[0].nutrients_per_100g).toMatchObject({ sodium: 0, iron: null });
  expect(data.targets).toContainEqual({ nutrient_key: "iron", amount: null, type: "min", valid_from: "2026-12-19" });
  expect(data.history[0]).toMatchObject({ entity: "profile", changed: [{ field: "weight_kg", before: null, after: 76.4 }] });
});

test("dosyaya kimlik, istek kimliği, oturum ve komşudan hiçbir şey girmez", async () => {
  const { app } = await startSite();
  await addNeighbor(app.db);
  const { me, cookie, call } = await startSite(app);
  await saveFood(me, claude("gizli-istek"), PUMPKIN_SEEDS);
  await createEntries(me, claude("gizli-istek-2"), { entries: [libraryEntry()] });
  const { data } = await call("GET", "/api/export");
  expect(data.entries).toHaveLength(1);
  expectNoTrace(data, "export");
  const text = JSON.stringify(data);
  const token = decodeURIComponent(cookie.split("=")[1] ?? "").split(".")[0] ?? "";
  expect(token.length).toBeGreaterThan(20);
  for (const secret of ["gizli-istek", "client_request_id", `"${ME}"`, "ben@ornek.test", token]) expect(text, secret).not.toContain(secret);
});

test("hiç verisi olmayan hesabın dosyası da açılır; geçmişin bütün sayfaları dosyadadır", async () => {
  const { me, call } = await startSite();
  const empty = (await call("GET", "/api/export")).data;
  expect([empty.foods, empty.entries, empty.history]).toEqual([[], [], []]);
  await createEntries(me, claude(), { entries: Array.from({ length: 100 }, (_, index) => freeEntry({ name: `${index}` })) });
  await createEntries(me, claude(), { entries: Array.from({ length: 100 }, (_, index) => freeEntry({ name: `${100 + index}` })) });
  await createEntries(me, claude(), { entries: [freeEntry({ name: "200" })] });
  const { data } = await call("GET", "/api/export");
  expect(data.history.map(({ subject }: any) => subject.name)).toEqual(Array.from({ length: 201 }, (_, index) => `${200 - index}`));
  expect(data.entries.map(({ name }: any) => name)).toEqual(Array.from({ length: 201 }, (_, index) => `${index}`));
});
