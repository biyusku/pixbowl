/** Hesaplar çoğaldıkça yavaşlayan sorgu testte belli olmaz, tablolar küçüktür. Burada süreye değil sorgunun yoluna bakılır. */
import { expect, test } from "vitest";
import { fillCrowd } from "../scripts/crowd-data.ts";
import { shownAccount } from "../src/server/auth/shown-account.ts";
import type { Db } from "../src/server/db/client.ts";
import { givePassword, ME, openTestDatabase, PASSWORD } from "./database.ts";
import { APP_URL, callMcp, obtainTokens, startApp } from "./helpers.ts";
import { queriesDuring, SHARED } from "./neighbor.ts";
import { openVisitor } from "./visitor.ts";

/** Kimseye ait olmayan, birkaç satırlık tablolar. */
const SMALL = [...SHARED, "jwks", "oauth_client", "oauth_resource", "oauth_client_resource"];

test("her yabancı anahtarın sütunlarıyla başlayan bir dizin vardır: silme, bağlı satırları tarayarak aramaz", async () => {
  const db = await openTestDatabase();
  const { rows } = await db.$client.query<{ name: string }>(`
    select conname as name from pg_constraint c
    where contype = 'f' and connamespace = 'public'::regnamespace and not exists (
      select 1 from pg_index i where i.indrelid = c.conrelid
        and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] @> c.conkey
        -- Kısmi dizin ancak anahtarın kendi boş değerlerini dışarıda bırakıyorsa sayılır: boş anahtar zaten aranmaz.
        and (i.indpred is null or exists (
          select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attnum = any(c.conkey)
            and pg_get_expr(i.indpred, i.indrelid) = format('(%I IS NOT NULL)', a.attname)))
    ) order by 1`);
  // Besin listesinden satır silinmez.
  expect(rows.map(({ name }) => name)).toEqual([
    "entry_nutrients_nutrient_key_nutrients_key_fk", "food_nutrients_nutrient_key_nutrients_key_fk", "targets_nutrient_key_nutrients_key_fk",
  ]);
});

type Plan = { "Node Type": string; "Relation Name"?: string; "Index Cond"?: string; Plans?: Plan[] };
const nodesOf = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(nodesOf)];

/** Sorgunun baştan sona okuduğu tablolar. Birkaç yüz satırda Postgres yine de taramayı seçerdi; o yüzden taramadan caydırılır. */
async function scannedBy(db: Db, { text, values }: { text: string; values: unknown[] }): Promise<string[]> {
  const { rows } = await db.$client.query<{ "QUERY PLAN": [{ Plan: Plan }] }>(`explain (format json) ${text}`, values);
  return nodesOf(rows[0]!["QUERY PLAN"][0].Plan).flatMap((node) => {
    const whole = node["Node Type"] === "Seq Scan" || (/^Index/.test(node["Node Type"]) && !node["Index Cond"]);
    return whole && node["Relation Name"] ? [node["Relation Name"]] : [];
  });
}

test("uygulama Postgres'e diskin SSD olduğunu söyler: yoksa tablo büyüyünce dolu hesabın ayı için dizini bırakır", async () => {
  // Kararın kendisi küçük tabloda görülmez; ölçümü `pnpm kalabalik` yapar.
  const { rows } = await (await openTestDatabase()).$client.query("show random_page_cost");
  expect(rows).toEqual([{ random_page_cost: "1.1" }]);
});

test("sitenin ve araçların hiçbir sorgusu herkesin satırlarını okumaz", async () => {
  const app = await startApp();
  await app.db.$client.query("insert into verification (id, identifier, value, expires_at) values ('eski', 'eski', 'yarım kalmış', '2020-01-01')");
  const tool = async (token: string, name: string, args: object = {}) => {
    const text = await (await callMcp(app, token, { method: "tools/call", params: { name, arguments: args } })).text();
    expect(text, name).toContain('"result"');
    expect(text, name).not.toContain('"isError":true');
  };
  const queries = await queriesDuring(async () => {
    const { access_token: token } = await obtainTokens(app);
    const headers = { cookie: await app.signIn(), origin: APP_URL, ...shownAccount(`${ME}@ornek.test`) };
    const site = async (path: string, method = "GET", body?: object) => {
      const response = await app.fetch(`/api${path}`, { method, headers: { ...headers, ...(body && { "content-type": "application/json" }) }, body: body && JSON.stringify(body) });
      expect(response.status, path).toBe(200);
      return response.json();
    };
    await tool(token, "upsert_foods", { client_request_id: "yiyecek", foods: [{ name: "Yoğurt", source: "label", nutrients_per_100g: { protein: 4 } }] });
    await tool(token, "log_entries", {
      client_request_id: "kayıt",
      entries: [{ eaten_at: "2026-12-19", meal: "lunch", food_id: 1, grams: 100, source: "label", confidence: "high" }],
    });
    await tool(token, "log_water", { client_request_id: "su", drinks: [{ amount_ml: 250 }, { amount_ml: 200 }] });
    await tool(token, "log_water", { client_request_id: "su-sil", remove: [2] });
    for (const name of ["get_meta", "get_summary", "search_foods", "list_entries", "get_targets", "get_profile"]) await tool(token, name);
    for (const path of ["/start", "/meta", "/summary", "/series?date_from=2026-12-14&date_to=2026-12-20", "/entries", "/foods", "/targets", "/targets/protein/history", "/profile", "/changes", "/export"]) await site(path);
    const { connections } = (await site("/connections")) as { connections: { id: string }[] };
    await site(`/connections/${connections[0]?.id}`, "DELETE");
    // Kütüphane yarım kalmış girişleri her yeni girişte siler: `verification` yalnızca o an sürenleri tutar.
    expect((await app.db.$client.query("select id from verification")).rows).toEqual([]);
    const visitor = openVisitor(app);
    expect((await visitor.signUp("yeni@ornek.test", PASSWORD)).status).toBe(200);
    expect((await visitor.enter("yeni@ornek.test", PASSWORD)).status).toBe(200);
    const change = { current_password: PASSWORD, new_password: "yepyeni bir parola" };
    expect((await visitor.ask("/api/auth/change-password", change, shownAccount("yeni@ornek.test"))).status).toBe(200);
    await givePassword({ db: app.db, userId: ME });
    await site("/account", "DELETE", { password: PASSWORD });
  });

  const { $client: client } = app.db;
  await client.query('delete from "user"');
  // Boş tabloda bütün yollar birdir. Yolu, dolu tablonun istatistiği seçsin.
  const connection = await client.connect();
  await fillCrowd(connection, { people: 200, entries: 20, fullEntries: 200 }).finally(() => connection.release());
  await client.query("set enable_seqscan = off");
  try {
    const scanned = new Set<string>();
    const statements = new Map(queries.filter(({ text }) => /^(select|insert|update|delete)\b/i.test(text)).map((query) => [query.text, query]));
    expect(statements.size).toBeGreaterThan(40);
    for (const query of statements.values()) {
      for (const table of await scannedBy(app.db, query)) if (!SMALL.includes(table)) scanned.add(`${table}: ${query.text}`);
    }
    // Yetki kodunun kime ait olduğu metnin içindedir, dizinle bulunamaz; süpürme de o an süren girişlere bakar.
    const others = [...scanned].filter((line) => !line.startsWith("verification: "));
    expect(others).toEqual([]);
  } finally {
    await client.query("reset enable_seqscan");
  }
});
