import * as z from "zod";

const LOOPBACK_HOSTS = new Set(["localhost"]);

/** Boş bırakılan değişken, hiç tanımlanmamış sayılır (Railway paneli boş değer kaydedebiliyor). */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema);

/** Sürücü bozuk adresi, içindeki parolayla birlikte hataya koyar; o yüzden adres ona gitmeden denetlenir. */
function isDatabaseUrl(value: string): boolean {
  try {
    const { protocol, hostname, pathname, username, password } = new URL(value);
    for (const part of [username, password, pathname]) decodeURIComponent(part);
    return ["postgres:", "postgresql:"].includes(protocol) && hostname !== "" && pathname.length > 1;
  } catch {
    return false;
  }
}

const FROM_GOOGLE = "zorunlu, Google Cloud'dan alınır; adımları README'de";
const fromGoogle = z.string({ error: FROM_GOOGLE }).min(1, FROM_GOOGLE);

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
  // İletiler gelen değeri yazmaz: adres parola taşır.
  DATABASE_URL: z
    .string({ error: "zorunlu, örnek: postgres://kullanici:parola@sunucu:5432/veritabani" })
    .refine(isDatabaseUrl, "postgres://kullanici:parola@sunucu:5432/veritabani biçiminde olmalı; paroladaki özel karakterler %xx diye yazılır"),
  BETTER_AUTH_SECRET: z
    .string({ error: "zorunlu, üretmek için: openssl rand -base64 32" })
    .min(32, "en az 32 karakter olmalı"),
  GOOGLE_CLIENT_ID: fromGoogle,
  GOOGLE_CLIENT_SECRET: fromGoogle,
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
  /** Parola taşır: hata iletisine ve günlüğe yazılmaz. */
  databaseUrl: string;
  secret: string;
  google: { clientId: string; clientSecret: string };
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
  const { APP_URL, DATABASE_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SETUP_TOKEN, PORT } = parsed.data;
  return {
    appUrl: APP_URL,
    mcpUrl: `${APP_URL}/mcp`,
    rpId: new URL(APP_URL).hostname,
    databaseUrl: DATABASE_URL,
    secret: BETTER_AUTH_SECRET,
    google: { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET },
    setupToken: SETUP_TOKEN,
    port: PORT,
  };
}
