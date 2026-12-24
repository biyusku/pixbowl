/** `pnpm silinenler`: yedekten dönen veritabanında, o andan sonra silinmiş hesapları bulur ve ancak istenirse siler. */
import { execFile } from "node:child_process";
import { beforeEach, expect, test } from "vitest";
import type { Db } from "../src/server/db/client.ts";
import { deleteAccount } from "../src/server/auth/delete-account.ts";
import { addUser, contentsOf, openTestDatabase } from "./database.ts";
import { databaseUrl } from "./postgres.ts";

const AT = "2026-12-20T10:00:00Z";
let old: Db;
let restored: Db;
let addresses: { ESKI_DATABASE_URL: string; YENI_DATABASE_URL: string };

const urlOf = async (db: Db) => databaseUrl((await db.$client.query<{ name: string }>("select current_database() as name")).rows[0]!.name);
const open = async (db: Db, id: string, created: string) => {
  const me = await addUser(db, id);
  await db.$client.query('update "user" set created_at = $2 where id = $1', [id, created]);
  return me;
};
const ids = async (db: Db) => (await db.$client.query<{ id: string }>('select id from "user" order by id')).rows.map(({ id }) => id);

const run = (args: string[], env: Record<string, string> = addresses) =>
  new Promise<{ code: number; out: string; err: string }>((resolve) =>
    execFile("node", ["--import", "tsx", "scripts/deleted-accounts.ts", ...args], { env: { PATH: process.env.PATH, ...env } }, (error, out, err) =>
      resolve({ code: Number(error?.code ?? 0), out, err }),
    ),
  );

beforeEach(async () => {
  [old, restored] = [await openTestDatabase(), await openTestDatabase()];
  addresses = { ESKI_DATABASE_URL: await urlOf(old), YENI_DATABASE_URL: await urlOf(restored) };
  // Yedeğin anındaki hesaplar. Dördü eskisinde de vardı; "silinen" ve "tam-o-an" sonradan silindi.
  for (const [id, created] of [["duran", "2026-12-01T00:00:00Z"], ["silinen", "2026-12-02T00:00:00Z"], ["tam-o-an", AT]] as const) {
    await open(old, id, created);
    await open(restored, id, created);
  }
  for (const userId of ["silinen", "tam-o-an"]) await deleteAccount({ db: old, userId });
  // Yedekten sonra eskisinde açılan; siteyi yenisine çevirdikten sonra yenisinde açılan.
  await open(old, "eskide-acilan", "2026-12-20T11:00:00Z");
  await open(restored, "yenide-acilan", "2026-12-20T10:00:01Z");
});

test("bayraksız yalnızca listeler; duran ve yedekten sonra açılmış hesapları saymaz, ad ve adres yazmaz", async () => {
  const before = [await contentsOf(old), await contentsOf(restored)];
  const { code, out, err } = await run(["--an", AT]);
  expect({ code, out, err }).toEqual({ code: 0, out: "Geri yüklenen andan sonra silinmiş hesap: 2\nsilinen\ntam-o-an\n", err: "" });
  expect([await contentsOf(old), await contentsOf(restored)]).toEqual(before);
  expect(await ids(restored)).toEqual(["duran", "silinen", "tam-o-an", "yenide-acilan"]);
  // Aynı an başka dilimle de yazılabilir.
  expect((await run(["--an", "2026-12-20T13:00:00+03:00"])).out).toBe(out);
});

test("bayrakla, yalnızca listelenenleri ve yalnızca yeni veritabanından siler; sayı tutmazsa hiçbirini silmez", async () => {
  const wrong = await run(["--an", AT, "--sil", "3"]);
  expect([wrong.code, wrong.err]).toEqual([1, "--sil 3 listelenen sayıyı tutmuyor; bir şey silinmedi.\n"]);
  expect(await ids(restored)).toHaveLength(4);

  const kept = await contentsOf(old);
  const { code, out } = await run(["--an", AT, "--sil", "2"]);
  expect([code, out.split("\n").at(-2)]).toEqual([0, "Yeni veritabanından silinen hesap: 2"]);
  expect(await ids(restored)).toEqual(["duran", "yenide-acilan"]);
  expect(JSON.stringify(await contentsOf(restored))).not.toMatch(/silinen|tam-o-an/);
  expect(await contentsOf(old)).toEqual(kept);
  expect((await run(["--an", AT])).out).toBe("Geri yüklenen andan sonra silinmiş hesap: 0\n");
});

test("adresler yer değiştirirse ya da eski veritabanı boşsa hiçbir hesap silinecek diye seçilmez", async () => {
  const swapped = await run(["--an", AT], { ESKI_DATABASE_URL: addresses.YENI_DATABASE_URL, YENI_DATABASE_URL: addresses.ESKI_DATABASE_URL });
  expect(swapped.out).toBe("Geri yüklenen andan sonra silinmiş hesap: 0\n");
  await old.$client.query('delete from "user"');
  const empty = await run(["--an", AT, "--sil", "3"]);
  expect([empty.code, empty.out, empty.err]).toEqual([1, "", expect.stringContaining("Adresleri denetle; bir şey silinmedi.")]);
  expect(await ids(restored)).toHaveLength(4);
});

test.each([
  ["an yok", [], {}],
  ["an dilimsiz", ["--an", "2026-12-20T10:00:00"], {}],
  ["bayrak sayısız", ["--an", AT, "--sil"], {}],
  ["bilinmeyen bayrak", ["--an", AT, "--hepsi"], {}],
  ["adres yok", ["--an", AT], { YENI_DATABASE_URL: "" }],
])("eksik ya da yanlış girdide kullanımını yazar: %s", async (_, args, env) => {
  const { code, out, err } = await run(args, { ...addresses, ...env });
  expect([code, out, err.split("\n")[0]]).toEqual([1, "", "Kullanımı: ESKI_DATABASE_URL ve YENI_DATABASE_URL ortam değişkenleriyle"]);
  expect(await ids(restored)).toHaveLength(4);
});

test("bağlanamayınca adresi ve parolayı yazmaz, yalnızca hatanın kodunu yazar", async () => {
  for (const [address, code] of [["postgres://kisi:gizli-parola@127.0.0.1:1/veri", "ECONNREFUSED"], ["postgres://kisi:gizli-parola@:bozuk", "ERR_INVALID_URL"]] as const) {
    const failed = await run(["--an", AT], { ...addresses, YENI_DATABASE_URL: address });
    expect(failed).toEqual({ code: 1, out: "", err: `Tamamlanamadı; veritabanı hatası: ${code}\n` });
  }
});
