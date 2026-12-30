/**
 * Parolasını unutan kişi için bağlantı üretir. Siteyi işleten, sunucunun içinde çalıştırır (README, "Parolasını unutan
 * kişi"); dışarıya açık bir uç yoktur. Bağlantı yalnızca buraya yazılır, günlüğe ve veritabanına girmez.
 */
import { createPasswordCode } from "./auth/new-password.ts";
import { isEmail } from "./auth/password.ts";
import { loadConfig } from "./config.ts";
import { openPool } from "./db/client.ts";
import { PAGE } from "./http/pages.ts";

/** Komutu çalıştıranın düzeltebileceği durum: iletisi olduğu gibi yazılır. */
class Refused extends Error {}

function readConfig() {
  try {
    return loadConfig(process.env);
  } catch (error) {
    // Yalnızca değişkenlerin adını söyler, değerlerini değil.
    throw new Refused((error as Error).message);
  }
}

async function run() {
  const [email = "", ...rest] = process.argv.slice(2).map((word) => word.trim());
  if (!isEmail(email) || rest.length > 0) throw new Refused("Kullanımı: komutun sonuna kişinin kayıtlı e-postasını yaz, örnek: … kisi@example.com");
  const { databaseUrl, appUrl } = readConfig();
  const db = openPool(databaseUrl, { max: 1 });
  try {
    const code = await createPasswordCode(db, email);
    if (code === null) throw new Refused("Bu e-postayla bir hesap yok.");
    console.log(`Bir kez ve 24 saat geçerli bağlantı; önceki bağlantısı artık geçmez:\n\n${appUrl}${PAGE.newPassword}#${code}\n\nYalnızca hesabın kayıtlı adresine, yeni bir iletiyle yolla.`);
  } finally {
    await db.$client.end();
  }
}

try {
  await run();
} catch (error) {
  // Veritabanının iletisi adres ya da satır içerebilir, yalnızca kodu yazılır.
  const { code, cause } = error as { code?: unknown; cause?: { code?: unknown } };
  console.error(error instanceof Refused ? error.message : `Tamamlanamadı; veritabanı hatası: ${String(cause?.code ?? code ?? "bilinmiyor")}`);
  process.exitCode = 1;
}
