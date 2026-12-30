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

const FOR_NOTICE = "yayında zorunlu, aydınlatma metninde yazar";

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
  CONTROLLER_NAME: optional(z.string().trim().min(1, FOR_NOTICE).optional()),
  CONTACT_EMAIL: optional(z.email("geçerli bir e-posta adresi değil").optional()),
  LANDING: optional(z.enum(["on", "off"], "on ya da off olmalı").default("on")),
  PORT: optional(z.coerce.number().int().min(0).max(65535).default(3000)),
}).superRefine((env, ctx) => {
  // Yerelde denerken gerekmez. Yayında metin, veriyi kimin işlediğini söylemeden açılamaz.
  if (LOOPBACK_HOSTS.has(new URL(env.APP_URL).hostname)) return;
  for (const name of ["CONTROLLER_NAME", "CONTACT_EMAIL"] as const) {
    if (env[name] === undefined) ctx.addIssue({ code: "custom", path: [name], message: FOR_NOTICE });
  }
});

export type Config = {
  /** Sitenin kök adresi. Issuer ve resource hep bundan türetilir. */
  appUrl: string;
  /** Kullanıcının asistanına yazdığı MCP adresi; OAuth `resource` değeriyle birebir aynıdır. */
  mcpUrl: string;
  /** Parola taşır: hata iletisine ve günlüğe yazılmaz. */
  databaseUrl: string;
  secret: string;
  /** Aydınlatma metninde yazan ad ve iletişim adresi. Yalnızca yerelde eksik olabilir. */
  controller: { name?: string; email?: string };
  /** Oturumsuz ziyaretçiye karşılama sayfası (derlenmişse) gösterilsin mi; kapalıysa uygulamanın kendi tanıtımı açılır. */
  landing: boolean;
  port: number;
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    // Değerleri değil yalnızca adları yaz: gizli değerler günlüğe düşmemeli.
    const lines = parsed.error.issues.map((issue) => `  ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Ortam değişkenleri hatalı:\n${lines.join("\n")}`);
  }
  const { APP_URL, DATABASE_URL, BETTER_AUTH_SECRET, CONTROLLER_NAME, CONTACT_EMAIL, LANDING, PORT } = parsed.data;
  return {
    appUrl: APP_URL,
    mcpUrl: `${APP_URL}/mcp`,
    databaseUrl: DATABASE_URL,
    secret: BETTER_AUTH_SECRET,
    controller: { name: CONTROLLER_NAME, email: CONTACT_EMAIL },
    landing: LANDING === "on",
    port: PORT,
  };
}
