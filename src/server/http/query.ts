import type { Context } from "hono";
import * as z from "zod";

/** Sayı, `true` ya da `false` gibi görünmeyen değer olduğu gibi kalır; neyin yanlış olduğunu servis söyler. */
const toNumber = (text: string): unknown => (/^\d+(\.\d+)?$/.test(text) ? Number(text) : text);
const toBoolean = (text: string): unknown => (text === "true" ? true : text === "false" ? false : text);

/**
 * Adreste her değer metindir. Hangi alanın sayı, doğru/yanlış ya da liste olduğu servisin girdi
 * şemasından okunur; uçlarda ayrıca yazılmaz. Liste hem virgülle (`nutrient_keys=energy,iron`) hem
 * adı yineleyerek verilebilir. Çevrilemeyen değer ve tanınmayan alan servise olduğu gibi gider, o da
 * alanı ve gelen değeri söyleyen hatayı verir.
 */
export function queryReader<Schema extends z.ZodType>(schema: Schema): (c: Context) => z.input<Schema> {
  const { properties = {} } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  const typeOf = (field: string) => (Object.hasOwn(properties, field) ? (properties[field] as { type?: string }).type : undefined);

  return (c) => {
    const fields = Object.entries(c.req.queries()).map(([field, values = []]) => {
      const type = typeOf(field);
      if (type === "array") return [field, values.flatMap((value) => value.split(","))];
      // Tek değerlik alan iki kez yazılmışsa hangisinin geçerli olduğu bilinmez; servis reddeder.
      const [value = ""] = values;
      if (values.length > 1) return [field, values];
      if (type === "integer" || type === "number") return [field, toNumber(value)];
      return [field, type === "boolean" ? toBoolean(value) : value];
    });
    return Object.fromEntries(fields) as z.input<Schema>;
  };
}
