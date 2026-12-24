/**
 * Siteyi yerelde dolu görmek için bugüne örnek kayıtlar yazar: `pnpm sample`.
 * Yalnızca boş veritabanına yazar; gerçek kayıtların arasına örnek karışmasın.
 */
import { createOwner, OWNER_ID } from "../src/server/auth/auth.ts";
import { prepareDatabase } from "../src/server/db/client.ts";
import { listEntries } from "../src/server/services/entries.ts";
import { searchFoods } from "../src/server/services/foods.ts";
import { getMeta } from "../src/server/services/meta.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { addSampleDay } from "./sample-data.ts";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL tanımlı değil");
if (process.env.RAILWAY_ENVIRONMENT_NAME) throw new Error("Örnek veri yalnızca yerelde yazılır");

const claude = asClaude({ databaseUrl: url, userId: OWNER_ID });
try {
  await prepareDatabase(url);
  // Kurulum daha yapılmadıysa sahip burada açılır; passkey sonradan da eklenebilir.
  await createOwner(claude.me.db);
  const isEmpty = (await searchFoods(claude.me, {})).total === 0 && (await listEntries(claude.me, { include_deleted: true })).total === 0;
  if (!isEmpty) throw new Error("Veritabanı boş değil, örnek veri yazılmadı");
  const { today } = await getMeta(claude.me, new Date());
  await addSampleDay(claude, today);
  console.log(`Örnek veri ${today} gününe yazıldı.`);
} finally {
  await claude.close();
}
