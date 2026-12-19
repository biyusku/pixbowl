/**
 * Siteyi yerelde dolu görmek için bugüne örnek kayıtlar yazar: `pnpm sample`.
 * Yalnızca boş veritabanına yazar; gerçek kayıtların arasına örnek karışmasın.
 */
import { listEntries } from "../src/server/services/entries.ts";
import { searchFoods } from "../src/server/services/foods.ts";
import { getMeta } from "../src/server/services/meta.ts";
import { asClaude } from "../tests/browser/sample.ts";
import { addSampleDay } from "./sample-data.ts";

const path = process.env.DATABASE_PATH;
if (!path) throw new Error("DATABASE_PATH tanımlı değil");
if (process.env.RAILWAY_ENVIRONMENT_NAME) throw new Error("Örnek veri yalnızca yerelde yazılır");

const claude = asClaude(path);
try {
  const isEmpty = searchFoods(claude.db, {}).total === 0 && listEntries(claude.db, { include_deleted: true }).total === 0;
  if (!isEmpty) throw new Error("Veritabanı boş değil, örnek veri yazılmadı");
  const { today } = getMeta(claude.db, new Date());
  addSampleDay(claude, today);
  console.log(`Örnek veri ${today} gününe yazıldı.`);
} finally {
  claude.close();
}
