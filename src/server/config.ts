import { relative, resolve } from "node:path";
import * as z from "zod";

const LOOPBACK_HOSTS = new Set(["localhost"]);

/** Boş bırakılan değişken, hiç tanımlanmamış sayılır (Railway paneli boş değer kaydedebiliyor). */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);

const envSchema = z.object({
  APP_URL: z.string({ error: "zorunlu, örnek: https://ornek.com" }).transform((value, ctx) => {
    const fail = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    if (!URL.canParse(value)) return fail("geçerli bir adres değil");
    const url = new URL(value);
    if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
      return fail("yalnızca kök adres olmalı, yol ya da sorgu içeremez (örnek: https://ornek.com)");
    }
    if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) {
      return fail("https olmalı; http yalnızca localhost için kabul edilir");
    }
    return url.origin;
  }),
  DATABASE_PATH: z.string({ error: "zorunlu, örnek: ./data/app.db" }).min(1),
  BETTER_AUTH_SECRET: z
    .string({ error: "zorunlu, üretmek için: openssl rand -base64 32" })
    .min(32, "en az 32 karakter olmalı"),
  SETUP_TOKEN: optional(z.string().min(32, "en az 32 karakter olmalı").optional()),
  PORT: optional(z.coerce.number().int().min(0).max(65535).default(3000)),
});

export type Config = {
  /** Sitenin kök adresi. Issuer, resource ve passkey rpID hep bundan türetilir. */
  appUrl: string;
  /** Kullanıcının Claude'a yazdığı MCP adresi; OAuth `resource` değeriyle birebir aynıdır. */
  mcpUrl: string;
  /** Passkey'in bağlı olduğu alan adı. */
  rpId: string;
  databasePath: string;
  secret: string;
  /** Tanımlı değilse passkey kaydı tamamen kapalıdır. */
  setupToken: string | undefined;
  port: number;
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    // Değerleri değil yalnızca adları yaz: gizli değerler günlüğe düşmemeli.
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Ortam değişkenleri hatalı:\n${lines.join("\n")}`);
  }
  const { APP_URL, DATABASE_PATH, BETTER_AUTH_SECRET, SETUP_TOKEN, PORT } = parsed.data;
  assertPersistentPath(DATABASE_PATH, env);
  return {
    appUrl: APP_URL,
    mcpUrl: `${APP_URL}/mcp`,
    rpId: new URL(APP_URL).hostname,
    databasePath: DATABASE_PATH,
    secret: BETTER_AUTH_SECRET,
    setupToken: SETUP_TOKEN,
    port: PORT,
  };
}

/**
 * Railway'de volume dışına yazılan dosya bir sonraki yayında silinir. Her şey çalışıyor gibi
 * görünürken veri kaybetmektense açılışta dur. Değişkenleri Railway kendisi tanımlar.
 */
function assertPersistentPath(databasePath: string, env: Record<string, string | undefined>) {
  if (!env.RAILWAY_ENVIRONMENT_NAME) return;
  const mount = env.RAILWAY_VOLUME_MOUNT_PATH;
  if (!mount) throw new Error("Railway'de çalışıyor ama servise volume bağlı değil; veriler kalıcı olmazdı.");
  if (relative(resolve(mount), resolve(databasePath)).startsWith("..")) {
    throw new Error(`DATABASE_PATH volume'un içinde olmalı, örnek: ${mount}/app.db`);
  }
}
