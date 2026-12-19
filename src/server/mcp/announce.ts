import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import * as z from "zod";

type Json = { [key: string]: unknown };
const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** Modelin işine yaramayan ama `tools/list`'i büyüten kısımları atar; şemanın kabul ettiği değerler değişmez. */
function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(tidy);
  if (!isJson(value)) return value;
  const { $schema: _schema, ...schema } = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, tidy(item)]));
  // `format` zaten söylüyor; yanındaki düzenli ifade 200 karakteri geçiyor.
  if (typeof schema.format === "string") delete schema.pattern;
  if (schema.maximum === Number.MAX_SAFE_INTEGER) delete schema.maximum;
  // Kayıt türünde anahtar zaten metindir.
  if (isJson(schema.propertyNames) && Object.keys(schema.propertyNames).join() === "type") delete schema.propertyNames;
  if (Array.isArray(schema.anyOf)) {
    const seen = new Map(schema.anyOf.map((option) => [JSON.stringify(option), option]));
    schema.anyOf = [...seen.values()];
  }
  return schema;
}

/**
 * Şemayı modele bütün alanlarıyla duyurur ama doğrulamayı SDK'ya bırakmaz.
 *
 * SDK girdiyi şemanın `validate`'iyle kendisi denetler ve hatayı "entries.1.grams: ..." diye, gelen değeri
 * söylemeden yazar. Burada `validate` her şeyi geçirir; girdiyi `addTool`, servislerle aynı `parseInput` ile
 * denetler ve servisin hata iletisini döndürür.
 */
export function announced(schema: z.ZodObject): StandardSchemaWithJSON<unknown, unknown> {
  const json = () => tidy(z.toJSONSchema(schema, { io: "input" })) as Json;
  return {
    "~standard": {
      version: 1,
      vendor: "follow",
      validate: (value) => ({ value }),
      jsonSchema: { input: json, output: json },
    },
  };
}
