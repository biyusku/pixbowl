import type { BetterAuthOptions } from "better-auth";
import { unexpectedError } from "../unexpected-error.ts";

/**
 * Better Auth'un günlüğü. Kütüphane hatayı olduğu gibi basar; veritabanı hatasında sorgunun değerleri de görünür, yani
 * oturum anahtarı, ad ve e-posta. Hata, öteki beklenmeyen hatalar gibi yalnızca türü ve yeriyle yazılır; iletinin de
 * ilk satırı alınır (değerler ikincide başlar) ve içindeki adresler silinir.
 */
export const authLogger: BetterAuthOptions["logger"] = {
  log: (level, message, ...details) => {
    const error = details.find((detail) => detail instanceof Error);
    if (error) {
      unexpectedError("auth_error", {}, error);
      return;
    }
    const [line = ""] = String(message).split("\n");
    const write = level === "error" ? console.error : console.warn;
    write(JSON.stringify({ event: "auth", level, message: line.replace(/\S+@\S+/g, "[adres]") }));
  },
};
