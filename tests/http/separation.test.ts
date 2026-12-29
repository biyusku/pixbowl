/** Bir kullanıcı ötekinin verisini hiçbir uçtan göremez ve değiştiremez. Yeni uç eklenince denemesi yazılmadan bu dosya geçmez. */
import { expect, test } from "vitest";
import { shownAccount } from "../../src/server/auth/shown-account.ts";
import { givePassword, ME, PASSWORD } from "../database.ts";
import { CONSENT } from "../settled.ts";
import { startApp, type TestApp } from "../helpers.ts";
import { addConnection, addNeighbor, expectNoTrace, expectOwned, NEIGHBOR_CONNECTION, NEIGHBOR_DRINKS, NEIGHBOR_ENTRIES, NEIGHBOR_FOODS, OWNED, queriesDuring, rowsOf, sharedKey } from "../neighbor.ts";
import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";
import { startSite } from "./helpers.ts";
import { saveFood } from "../foods.ts";

type Step = [route: string, path: string, body?: object];

/** Boş kütüphaneye bir yiyecek konduktan sonra bu sırayla atılan geçerli istekler. */
const STEPS: Step[] = [
  ["GET /api/start", "/api/start"],
  ["POST /api/start/consent", "/api/start/consent", CONSENT],
  ["POST /api/start/step", "/api/start/step", { step: "targets" }],
  ["POST /api/entries", "/api/entries", { entries: [libraryEntry(), freeEntry(), freeEntry({ eaten_at: "2026-12-18", nutrients: { iron: 90 } })] }],
  ["PATCH /api/entries/:id", "/api/entries/1", { grams: 90, note: "evde" }],
  ["DELETE /api/entries/:id", "/api/entries/2"],
  ["POST /api/entries/:id/restore", "/api/entries/2/restore"],
  ["POST /api/water", "/api/water", { drinks: [{ amount_ml: 250 }, { amount_ml: 5000, drunk_at: "2026-12-18" }] }],
  ["DELETE /api/water/:id", "/api/water/1"],
  ["POST /api/water/:id/restore", "/api/water/1/restore"],
  ["PUT /api/targets", "/api/targets", { targets: [{ nutrient_key: "iron", amount: 18, type: "min", valid_from: "2026-12-19" }] }],
  ["PATCH /api/profile", "/api/profile", { birth_year: 1996, sex: "male", height_cm: 178, weight_kg: 76, activity_level: "light", goal: "maintain" }],
  ["GET /api/meta", "/api/meta"],
  ["GET /api/account", "/api/account"],
  ["GET /api/export", "/api/export"],
  ["GET /api/summary", "/api/summary"],
  ["GET /api/summary", "/api/summary?period=week&date=2026-12-19"],
  ["GET /api/series", "/api/series?date_from=2026-12-13&date_to=2026-12-19"],
  ["GET /api/entries", "/api/entries?include_deleted=true"],
  ["GET /api/entries", "/api/entries?query=corba"],
  ["GET /api/foods", "/api/foods"],
  ["GET /api/foods", "/api/foods?query=cekirdek"],
  ["DELETE /api/foods/:id", "/api/foods/1"],
  ["GET /api/foods", "/api/foods"],
  ["POST /api/foods/:id/restore", "/api/foods/1/restore"],
  ["GET /api/targets", "/api/targets"],
  ["GET /api/targets/:nutrient_key/history", "/api/targets/iron/history"],
  ["GET /api/profile", "/api/profile"],
  ["GET /api/changes", "/api/changes"],
  ["GET /api/connections", "/api/connections"],
  ["DELETE /api/connections/:id", "/api/connections/1"],
  ["DELETE /api/account", "/api/account", { password: PASSWORD }],
];

/** Beslenme verisi vermeyen uçlar: izin isteyen istemci kim, yetki ve onay, giriş ve parola. */
const WITHOUT_DATA = new Set([
  "GET /api/consent",
  "GET /api/auth/oauth2/authorize",
  "POST /api/auth/oauth2/consent",
  "POST /api/auth/sign-in/email",
  "POST /api/auth/sign-up/email",
  "POST /api/auth/change-password",
  "POST /api/auth/new-password",
  "POST /api/auth/new-password/link",
]);

const routesOf = ({ app }: TestApp) =>
  new Set(
    app.routes
      .filter(({ method, path }) => method !== "ALL" && path.startsWith("/api/"))
      .map(({ method, path }) => `${method} ${path}`)
      .filter((route) => !WITHOUT_DATA.has(route)),
  );

/** Oturumu açık kullanıcı; istenirse komşusu da dolu veriyle aynı veritabanındadır. */
async function start({ neighbor: withNeighbor }: { neighbor: boolean }) {
  const app = await startApp();
  const neighbor = withNeighbor ? await addNeighbor(app.db) : undefined;
  const site = await startSite(app);
  await saveFood(site.me, { actor: "claude" }, PUMPKIN_SEEDS);
  await addConnection(site.me, "1");
  await givePassword(site.me);
  let writes = 0;
  const request = (route: string, path: string, body?: object) => {
    const [method = ""] = route.split(" ");
    return site.call(method, path, { body, key: method === "GET" ? undefined : sharedKey(writes++), headers: shownAccount("ben@ornek.test") });
  };
  return { ...site, neighbor: neighbor!, request };
}

test("her ucun ayrım denemesi var", async () => {
  expect(new Set(STEPS.map(([route]) => route))).toEqual(routesOf(await startApp()));
});

test("hiçbir ucun yanıtı komşunun verisiyle değişmez, komşunun hiçbir satırı değişmez", async () => {
  const alone = await start({ neighbor: false });
  const expected = [];
  for (const step of STEPS) expected.push(await alone.request(...step));

  const { request, neighbor } = await start({ neighbor: true });
  const before = await rowsOf(neighbor);
  for (const [index, step] of STEPS.entries()) {
    const label = `${step[0]} ${step[1]}`;
    const { status, data } = await request(...step);
    expect(status, label).toBe(200);
    expect(data, label).toEqual(expected[index]?.data);
    expectNoTrace(data, label);
  }
  expect(await rowsOf(neighbor)).toEqual(before);
});

test("kişisel tabloya giden her sorgu oturumdaki kullanıcıyı söyler", async () => {
  const { request } = await start({ neighbor: true });
  const queries = await queriesDuring(async () => {
    for (const step of STEPS) await request(...step);
  });
  expect(expectOwned(queries, ME)).toEqual(new Set(OWNED));
});

test("komşunun numarası, hiç olmayan numarayla birebir aynı yanıtı alır ve hiçbir şey yazılmaz", async () => {
  const { me, neighbor, request } = await start({ neighbor: true });
  const MISSING = 987654;
  const attempts = (id: number): Step[] => [
    ["PATCH /api/entries/:id", `/api/entries/${id}`, { note: "benim" }],
    ["PATCH /api/entries/:id", `/api/entries/${id}`, { grams: 10 }],
    ["DELETE /api/entries/:id", `/api/entries/${id}`],
    ["POST /api/entries/:id/restore", `/api/entries/${id}/restore`],
    ["DELETE /api/water/:id", `/api/water/${id}`],
    ["POST /api/water/:id/restore", `/api/water/${id}/restore`],
    ["DELETE /api/foods/:id", `/api/foods/${id}`],
    ["POST /api/foods/:id/restore", `/api/foods/${id}/restore`],
    ["DELETE /api/connections/:id", `/api/connections/${id}`],
  ];
  const withFood = (food_id: number): Step => ["POST /api/entries", "/api/entries", { entries: [freeEntry(), libraryEntry({ food_id })] }];
  // Adresinde numara taşıyan uçların hepsi burada da var.
  expect(new Set(attempts(1).map(([route]) => route))).toEqual(new Set(STEPS.map(([route]) => route).filter((route) => route.includes(":id"))));

  const before = [await rowsOf(me), await rowsOf(neighbor)];
  const compare = async (foreign: Step, missing: Step, id: number, status: number) => {
    const [seen, unknown] = [await request(...foreign), await request(...missing)];
    expect(seen.status, foreign[1]).toBe(status);
    expect({ ...seen, headers: null }, foreign[1]).toEqual({
      status: unknown.status,
      headers: null,
      data: JSON.parse(JSON.stringify(unknown.data).replaceAll(String(MISSING), String(id))),
    });
  };
  expect(NEIGHBOR_ENTRIES).toContain(NEIGHBOR_CONNECTION);
  for (const id of NEIGHBOR_ENTRIES) {
    for (const [index, foreign] of attempts(id).entries()) await compare(foreign, attempts(MISSING)[index] as Step, id, 404);
  }
  // Komşunun yiyecek ve su numaraları kayıtlarınınkiyle aynıdır, onların uçları da yukarıda denendi.
  expect(NEIGHBOR_ENTRIES).toEqual(expect.arrayContaining([...NEIGHBOR_FOODS, ...NEIGHBOR_DRINKS]));
  for (const id of NEIGHBOR_FOODS) await compare(withFood(id), withFood(MISSING), id, 400);
  expect([await rowsOf(me), await rowsOf(neighbor)]).toEqual(before);
});

test("geçmişin devamı komşunun satır numarasıyla istenince de yalnızca kendi satırları gelir", async () => {
  const { request } = await start({ neighbor: true });
  const { data } = await request("GET /api/changes", "/api/changes?before_id=1010");
  expect(data.changes).toHaveLength(1);
  expectNoTrace(data, "before_id");
});

test("hiçbir uç kullanıcı kimliğini girdi olarak kabul etmez", async () => {
  const { request, neighbor, me } = await start({ neighbor: true });
  const before = await rowsOf(neighbor);
  for (const [route, path, body] of STEPS) {
    const url = route.startsWith("GET") ? `${path}${path.includes("?") ? "&" : "?"}user_id=${neighbor.userId}` : path;
    const { status, data } = await request(route, url, body && { ...body, user_id: neighbor.userId });
    // Tanımayan uç reddeder; sorgusu olmayan uç yok sayar ve yine oturumun sahibini verir.
    if (status === 200) expect(JSON.stringify(data), route).not.toContain("KOMSU");
    else expect(status, route).toBeGreaterThanOrEqual(400);
    if (body) expect(status, route).toBe(400);
  }
  expect(await rowsOf(neighbor)).toEqual(before);
  expect(me.userId).toBe(ME);
});
