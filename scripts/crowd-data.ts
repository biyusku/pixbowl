/** Kalabalığın verisi, ölçüm ve dizin testi için: hepsi uydurmadır ve SQL ile topluca yazılır, servislerden geçirmek saatler sürerdi. */
import type { ClientBase } from "pg";
import { CONSENT_VERSION } from "../src/server/legal/consent.ts";
import { NOTICE_VERSION } from "../src/server/legal/notice.ts";
import { CAPACITY } from "../src/server/services/capacity.ts";

export type Crowd = { people: number; /** Hesap başına. */ entries: number; /** Birinci hesap ötekilerden doludur. */ fullEntries: number };
const ENTRIES_PER_DAY = 5;
const FOODS = 60;
const NUTRIENTS_PER_ROW = 15;
export const CLIENT_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";

/** Hesabın numarası kütüphaneninki gibi 32 harftir: dizinlerin boyu da gerçeğe benzesin. */
export const personId = (n: string) => `md5('kisi' || ${n})`;
const known = `(select key, sort_order from nutrients order by sort_order, key limit ${NUTRIENTS_PER_ROW}) k`;

/** Kayıtlar gerçekte olduğu gibi iç içe yazılır: herkesin aynı günü yan yana durur, bir hesabın satırları dağınıktır. */
const stepsFor = ({ people, entries, fullEntries }: Crowd) => [
  `insert into "user" (id, name, email, email_verified)
   select ${personId("n")}, '', 'kisi' || n || '@ornek.test', false from generate_series(1, ${people}) n`,
  `insert into account (id, account_id, provider_id, user_id, password, updated_at) select 'hesap' || id, id, 'credential', id, repeat('0', 161), now() from "user"`,
  `insert into profile (user_id, birth_year, sex, height_cm, weight_kg, activity_level, goal, time_zone, day_start)
   select id, 1990, 'male', 178, 80, 'moderate', 'maintain', 'Europe/Istanbul', '04:00' from "user"`,
  `insert into consents select id, '${CONSENT_VERSION}', '${NOTICE_VERSION}', now() from "user"`,
  // Her besinin üç hedefi: ilk günden beri olan ve sonradan iki kez değişen.
  `insert into targets (user_id, nutrient_key, amount, type, valid_from)
   select u.id, k.key, 100 + g, 'min', current_date - g * 60 from "user" u, nutrients k, generate_series(0, 2) g`,
  `insert into foods (user_id, name, brand, aliases, default_portion_g, source, verified)
   select u.id, (array['Yoğurt','Ekmek','Muz','Peynir','Mercimek çorbası','Tavuk göğsü'])[1 + n % 6] || ' ' || n, 'Marka ' || n % 9,
          '["eş ad","başka ad"]', 100, 'label', true
   from generate_series(1, ${FOODS}) n, "user" u order by n, u.id`,
  `insert into food_nutrients select f.id, k.key, random() * 50 from foods f, ${known}`,
  `create temporary table kitaplik as select user_id, array_agg(id) as ids from foods group by user_id`,
  `insert into entries (user_id, day, eaten_at, meal, name, food_id, grams, grams_basis, edible_grams, source, confidence, created_by)
   select u.id, current_date - n / ${ENTRIES_PER_DAY}, (current_date - n / ${ENTRIES_PER_DAY})::text || 'T1' || n % ${ENTRIES_PER_DAY} || ':20:00+03:00',
          (array['breakfast','lunch','dinner','snack','supplement'])[1 + n % 5], 'Yemek ' || n % 200,
          case when n % 2 = 0 then f.ids[1 + n % ${FOODS}] end, 150, 'eaten', 150, 'label', 'high', 'claude'
   from generate_series(0, ${fullEntries - 1}) n, "user" u join kitaplik f on f.user_id = u.id
   where n < ${entries} or u.email = 'kisi1@ornek.test' order by n desc, u.id`,
  `insert into entry_nutrients select e.id, k.key, random() * 100 from entries e, ${known}`,
  `insert into audit_log (user_id, at, actor, entity, entity_id, action, after)
   select e.user_id, now() - (current_date - e.day) * interval '1 day', 'claude', 'entry', e.id::text, 'create',
          json_build_object('id', e.id, 'day', e.day, 'eaten_at', e.eaten_at, 'meal', e.meal, 'name', e.name, 'food_id', e.food_id, 'grams', e.grams,
            'grams_basis', e.grams_basis, 'edible_grams', e.edible_grams, 'edible_ratio', null, 'quantity_text', null, 'source', e.source,
            'confidence', e.confidence, 'note', null, 'created_by', e.created_by, 'deleted_at', null, 'nutrients', k.amounts)
   from entries e, (select json_object_agg(key, 12.345) as amounts from ${known}) k order by e.id`,
  `insert into water (user_id, day, drunk_at, amount_ml, created_by)
   select e.user_id, e.day, e.eaten_at, 250, case when e.id % 3 = 0 then 'claude' else 'manual' end from entries e order by e.id`,
  // Yanıtlar otuz gün saklanır; her biri günün özetini taşır.
  `insert into client_requests
   select e.user_id, 'istek-' || e.id, 'create_entries', md5(e.id::text), k.summary, now() - (current_date - e.day) * interval '1 day'
   from entries e, (select json_agg(n) as summary from nutrients n) k where e.day > current_date - 30`,
  `insert into session (id, expires_at, token, updated_at, user_id)
   select 'oturum' || n || u.id, now() + (n * 5 - 5) * interval '1 day', md5(n || u.id), now(), u.id from "user" u, generate_series(1, 3) n`,
  `insert into oauth_client (id, client_id, name, redirect_uris) values ('istemci', '${CLIENT_ID}', 'Claude', '{}') on conflict do nothing`,
  `insert into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
   select 'izin' || id, '${CLIENT_ID}', id, '{}', now() - interval '90 days', now() - interval '90 days' from "user"`,
  `insert into connections (consent_id, user_id, last_used_at) select 'izin' || id, id, now() - interval '1 day' from "user"`,
  // Her yenileme yeni bir satırdır, eskisi durur.
  `insert into oauth_refresh_token (id, token, client_id, user_id, expires_at, created_at, revoked, scopes)
   select 'yenileme' || n || u.id, md5('y' || n || u.id), '${CLIENT_ID}', u.id, now() + interval '30 days', now(), case when n > 1 then now() end, '{}'
   from "user" u, generate_series(1, 100) n`,
  // Claude'un belirteçleri imzalıdır ve burada durmaz; tablo yine de boş ölçülmesin.
  `insert into oauth_access_token (id, token, client_id, user_id, expires_at, created_at, scopes)
   select 'erisim' || id, md5('e' || id), '${CLIENT_ID}', id, now(), now(), '{}' from "user"`,
  // Yarıda bırakılmış girişlerden ve bağlamalardan kalanlar.
  `insert into verification (id, identifier, value, expires_at)
   select 'yarim' || n, md5('k' || n), json_build_object('type', 'authorization_code', 'userId', md5('yok' || n), 'query', repeat('x', 400))::text, now()
   from generate_series(1, 2000) n`,
];

const BIGGEST = `(select id from "user" where id = ${personId("2")}) u`;
/** İkinci hesabı izin verilen en dolu haline getirir. */
const toCapacity = ({ entries }: Crowd) => [
  `insert into foods (user_id, name, aliases, source, verified) select u.id, 'Yiyecek ' || n, '[]', 'label', true from ${BIGGEST}, generate_series(1, ${CAPACITY.foods - FOODS}) n`,
  `insert into food_nutrients select f.id, k.key, 1 from foods f join ${BIGGEST} on f.user_id = u.id, ${known} on conflict do nothing`,
  `insert into entries (user_id, day, meal, name, food_id, grams, grams_basis, edible_grams, source, confidence, created_by)
   select u.id, current_date - n / 20, 'lunch', 'Yemek ' || n, f.ids[1 + n % ${CAPACITY.foods}], 150, 'eaten', 150, 'label', 'high', 'claude'
   from ${BIGGEST}, (select array_agg(id) as ids from foods where user_id = ${personId("2")}) f, generate_series(1, ${CAPACITY.entries - entries}) n`,
  `insert into entry_nutrients select e.id, k.key, 1 from entries e join ${BIGGEST} on e.user_id = u.id, ${known} on conflict do nothing`,
  `insert into water (user_id, day, amount_ml, created_by)
   select u.id, current_date - n / 20, 250, 'manual' from ${BIGGEST}, generate_series(1, ${CAPACITY.water - entries}) n`,
];

/** Satırlar birbirine uygun üretilir; her biri için yabancı anahtara bakmak süreyi katlardı. Yalnızca bu bağlantıda kapanır. */
async function write(client: ClientBase, steps: string[]): Promise<void> {
  await client.query("set session_replication_role = replica");
  await client.query("set synchronous_commit = off");
  for (const step of steps) await client.query(step);
  await client.query("set session_replication_role = origin");
  // Canlı bir veritabanında bunu Postgres kendiliğinden yapar.
  await client.query("vacuum analyze");
}

export const fillCrowd = (client: ClientBase, crowd: Crowd) => write(client, stepsFor(crowd));
export const fillToCapacity = (client: ClientBase, crowd: Crowd) => write(client, toCapacity(crowd));
