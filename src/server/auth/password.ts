import { APIError } from "better-auth/api";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import * as z from "zod";
import { COMMON_PASSWORDS } from "./common-passwords.ts";

/** Karakter olarak. Üst sınır uzun bir cümleye yeter; özet hesabına verilen metin sınırsız büyümesin. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const;

/** Aynı parola bir telefonda bileşik, ötekinde ayrık harfle ("ş" ya da "s" ile çengel) gelebilir. */
export const cleanPassword = (value: unknown): string => (typeof value === "string" ? value.normalize("NFC") : "");
/** Aynı e-posta farklı yazılışla ikinci hesap açamasın. */
export const cleanEmail = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

const emailSchema = z.email().max(254);
export const isEmail = (email: string): boolean => emailSchema.safeParse(email).success;

/** Kişinin düzeltebileceği sorun ve hangi alanda olduğu. İleti olduğu gibi gösterilir; girilen değer içinde geçmez. */
export type FieldProblem = { code: string; field: "email" | "password" | "new_password"; message: string };

export const EMAIL_INVALID: FieldProblem = { code: "email_invalid", field: "email", message: "Geçerli bir e-posta adresi yaz." };

const charactersOf = (text: string) => [...text];
const simplify = (text: string) =>
  text.toLowerCase().replaceAll("ı", "i").normalize("NFD").replaceAll(/\p{M}/gu, "");

/** Bütün karakterleri aynı (11111111) ya da hep bir artıp azalan (12345678, 87654321, abcdefgh). Dokuzdan sonra sıfır gelir. */
function isRun(text: string): boolean {
  const codes = charactersOf(text.replace(/90/g, "9:").replace(/09/g, ":9")).map((character) => character.codePointAt(0) ?? 0);
  const steps = new Set(codes.slice(1).map((code, index) => code - (codes[index] ?? 0)));
  return steps.size <= 1 && [undefined, 0, 1, -1].includes([...steps][0]);
}

/** Yeni parola neden kabul edilmiyor. Büyük harf, rakam gibi bileşim kuralı yoktur: uzunluk ve bilinen parola olmaması yeter. */
export function passwordProblem(password: string, email: string, field: FieldProblem["field"] = "password"): FieldProblem | undefined {
  const problem = (code: string, message: string) => ({ code, field, message });
  const { length } = charactersOf(password);
  if (length < PASSWORD_LENGTH.min) return problem("password_too_short", `Parola en az ${PASSWORD_LENGTH.min} karakter olmalı.`);
  if (length > PASSWORD_LENGTH.max) return problem("password_too_long", `Parola en çok ${PASSWORD_LENGTH.max} karakter olabilir.`);
  const simple = simplify(password.trim());
  if ([email, email.split("@")[0]].some((own) => own !== undefined && simple === simplify(own))) {
    return problem("password_is_email", "E-postan parola olamaz. Başka bir parola seç.");
  }
  if (COMMON_PASSWORDS.has(simple) || isRun(simple)) return problem("password_too_common", "Bu parola çok yaygın, kolay bulunur. Başka bir parola seç.");
  return undefined;
}

/** Aynı anda hesaplanan özet. Biri 32 MB bellek ve bir çekirdeği yaklaşık 70 ms tutar; Node'un dört iş parçacığından ikisi boş kalır. */
const RUNNING = 2;
/** Sırada bekleyebilecek özet; sonuncusu yaklaşık iki saniye bekler. */
const WAITING = 50;

/** Sıra dolu: isteğe hemen "yoğun" denir, sunucu ötekilere çalışmayı sürdürür. */
export class TooBusy extends APIError {
  constructor() {
    super("SERVICE_UNAVAILABLE", { code: "busy", message: "Şu an çok kişi giriş yapıyor. Birkaç saniye sonra yeniden dene." });
  }
}

/** İşleri sıraya koyar: aynı anda en çok `running` tanesi çalışır, en çok `waiting` tanesi bekler. */
export function createTurns({ running, waiting }: { running: number; waiting: number }) {
  let busy = 0;
  const queue: (() => void)[] = [];
  return async function inTurn<Result>(run: () => Promise<Result>): Promise<Result> {
    if (busy >= running) {
      if (queue.length >= waiting) throw new TooBusy();
      // Yer, bitenden sıradakine doğrudan geçer.
      await new Promise<void>((resolve) => queue.push(resolve));
    } else busy++;
    try {
      return await run();
    } finally {
      const next = queue.shift();
      if (next) next();
      else busy--;
    }
  };
}

/** Better Auth'un scrypt özeti, sırayla. Sıra sunucunun bütün parola işlerinde ortaktır. */
export function createHasher() {
  const inTurn = createTurns({ running: RUNNING, waiting: WAITING });
  return {
    hash: (password: string) => inTurn(() => hashPassword(password)),
    verify: (input: { hash: string; password: string }) => inTurn(() => verifyPassword(input)),
  };
}
