/** Claude'un gördüğü araç listesi: eksiksiz mi ve servislerin gerçekten kabul ettiğiyle aynı mı. */
import { beforeAll, describe, expect, test } from "vitest";
import * as z from "zod";
import { INSTRUCTIONS } from "../../src/server/mcp/handler.ts";
import { createEntriesInput, entryIdInput, listEntriesInput, updateEntriesInput } from "../../src/server/services/entries.ts";
import { upsertFoodsInput } from "../../src/server/services/food-writes.ts";
import { searchFoodsInput } from "../../src/server/services/foods.ts";
import { updateProfileInput } from "../../src/server/services/profile.ts";
import { getSummaryInput } from "../../src/server/services/summary.ts";
import { getTargetsInput, setTargetsInput } from "../../src/server/services/targets.ts";
import { logWaterInput } from "../../src/server/services/water.ts";
import { EXAMPLES, READ_TOOLS, WRITE_TOOLS } from "./examples.ts";
import { newId, startTools } from "./helpers.ts";

type Json = { [key: string]: any };

/** Aracın arkasındaki servis şeması ve aracın ona bilerek eklediği alanlar. */
const SERVICES: Record<string, { schema?: z.ZodObject; extra?: string[] }> = {
  get_meta: {},
  log_entries: { schema: createEntriesInput },
  update_entries: { schema: updateEntriesInput },
  delete_entry: { schema: entryIdInput },
  restore_entry: { schema: entryIdInput },
  log_water: { schema: logWaterInput },
  list_entries: { schema: listEntriesInput, extra: ["include_nutrients"] },
  get_summary: { schema: getSummaryInput },
  get_targets: { schema: getTargetsInput },
  set_targets: { schema: setTargetsInput },
  search_foods: { schema: searchFoodsInput, extra: ["include_nutrients"] },
  upsert_foods: { schema: upsertFoodsInput },
  get_profile: {},
  update_profile: { schema: updateProfileInput },
};

/** Adı ve tipi (seçenek listesi, birimi adında) ne olduğunu söyleyen ya da araç açıklamasının anlattığı alanlar. */
const SELF_EVIDENT = new Set(
  "id entries foods targets meal name brand note limit offset birth_year sex height_cm weight_kg activity_level goal".split(" "),
);

/** Şemadaki bütün alanlar, iç içe olanlar dahil: "entries[].grams" → alanın şeması. */
function fieldsOf(schema: Json, path = ""): Map<string, Json> {
  const fields = new Map<string, Json>();
  for (const [name, field] of Object.entries<Json>(schema.properties ?? {})) {
    fields.set(path + name, field);
    for (const [key, inner] of fieldsOf(field.items ?? {}, `${path}${name}[].`)) fields.set(key, inner);
  }
  return fields;
}

/** Örnek girdide dolu olan alanların yolları, fieldsOf ile aynı biçimde. */
function pathsIn(value: Json, path = ""): string[] {
  return Object.entries(value).flatMap(([name, item]) => [
    path + name,
    ...(Array.isArray(item) ? item : []).flatMap((row) => (row instanceof Object ? pathsIn(row, `${path}${name}[].`) : [])),
  ]);
}

let tools: Map<string, Json>;
let call: Awaited<ReturnType<typeof startTools>>["call"];
beforeAll(async () => {
  const started = await startTools();
  call = started.call;
  tools = new Map((await started.client.listTools()).tools.map((tool) => [tool.name, tool]));
});
const announcedOf = (name: string): Json => tools.get(name)?.inputSchema;

/** Zorunlu alanların yolları, iç içe olanlar dahil. */
const requiredIn = (schema: Json, path = ""): string[] => [
  ...(schema.required ?? []).map((name: string) => path + name),
  ...Object.entries<Json>(schema.properties ?? {}).flatMap(([name, field]) => requiredIn(field.items ?? {}, `${path}${name}[].`)),
];

/**
 * Yayınlanmış araçlar ve zorunlu alanları. İstemci eski listeyi saklayabilir: adı değişen, kalkan ya da yeni bir alanı
 * zorunlu tutan araç orada hata verir (kararlar.md). Yeni araç yayınlanınca buraya eklenir, buradan bir şey silinmez;
 * zorunlu alan yalnızca kalkabilir.
 */
const PUBLISHED: Record<string, string[]> = {
  get_meta: [],
  log_entries: ["client_request_id", "entries", "entries[].eaten_at", "entries[].meal", "entries[].source", "entries[].confidence"],
  update_entries: ["client_request_id", "entries", "entries[].id"],
  delete_entry: ["client_request_id", "id"],
  restore_entry: ["client_request_id", "id"],
  log_water: ["client_request_id", "drinks[].amount_ml"],
  list_entries: [],
  get_summary: [],
  get_targets: [],
  set_targets: ["client_request_id", "targets", "targets[].nutrient_key", "targets[].amount", "targets[].type", "targets[].valid_from"],
  search_foods: [],
  upsert_foods: ["client_request_id", "foods"],
  get_profile: [],
  update_profile: ["client_request_id"],
};

test("yayınlanmış hiçbir araç kalkmadı, adı değişmedi, yeni bir alanı zorunlu tutmuyor", () => {
  expect(Object.keys(PUBLISHED).filter((name) => !tools.has(name))).toEqual([]);
  const added = Object.entries(PUBLISHED).flatMap(([name, known]) => requiredIn(announcedOf(name)).filter((path) => !known.includes(path)).map((path) => `${name}: ${path}`));
  expect(added).toEqual([]);
});

test("tools/list bütün araçları verir, kapsamına uygun işaretlerle", () => {
  expect([...tools.keys()].sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
  const destructive = ["delete_entry", "log_water", "set_targets", "update_entries", "update_profile", "upsert_foods"];
  for (const [name, { annotations, title, description }] of tools) {
    expect([title, description]).toEqual([expect.any(String), expect.any(String)]);
    expect(annotations).toEqual(
      READ_TOOLS.includes(name)
        ? { readOnlyHint: true, openWorldHint: false }
        : { readOnlyHint: false, destructiveHint: destructive.includes(name), idempotentHint: true, openWorldHint: false },
    );
  }
});

test("adından anlaşılmayan her alanın açıklaması vardır", () => {
  const silent = [...tools].flatMap(([name, tool]) =>
    [...fieldsOf(tool.inputSchema)]
      .filter(([path, field]) => !field.description && !SELF_EVIDENT.has(path.split(".").at(-1) ?? ""))
      .map(([path]) => `${name}: ${path}`),
  );
  expect(silent).toEqual([]);
});

test("besin miktarı alan her araç birimleri yazar ya da nerede olduğunu söyler", () => {
  for (const name of ["log_entries", "set_targets", "upsert_foods"]) {
    const texts = [tools.get(name)?.description, ...[...fieldsOf(announcedOf(name)).values()].map(({ description }) => description)];
    expect(texts.join("\n"), name).toMatch(/energy kcal, protein g|Birimler get_meta'da|get_meta'daki birimde/);
  }
  expect(tools.get("get_meta")?.description).toContain("birimleriyle");
});

describe.each(Object.entries(SERVICES))("%s: duyurulan şema ile servis ayrışmaz", (name, { schema, extra = [] }) => {
  test("alanlar, zorunluluklar ve seçenekler servis şemasıyla aynı", () => {
    const own = [...extra, ...(WRITE_TOOLS.includes(name) ? ["client_request_id"] : [])];
    const announced = fieldsOf(announcedOf(name));
    const service = schema ? (z.toJSONSchema(schema, { io: "input" }) as Json) : {};
    expect([...announced.keys()].filter((path) => !own.includes(path)).sort()).toEqual([...fieldsOf(service).keys()].sort());

    expect((announcedOf(name).required ?? []).filter((field: string) => !own.includes(field)).sort()).toEqual([...(service.required ?? [])].sort());

    const options = (field?: Json) => field?.enum ?? field?.anyOf?.find((option: Json) => option.enum)?.enum;
    for (const [path, field] of fieldsOf(service)) expect(options(announced.get(path)), path).toEqual(options(field));
  });

  test("bilinmeyen alana kapalı olduğunu her düzeyde söyler", () => {
    const schema = announcedOf(name);
    const lists = [...fieldsOf(schema).values()].flatMap((field) => (field.items?.properties ? [field.items] : []));
    for (const object of [schema, ...lists]) expect(object.additionalProperties).toBe(false);
  });

  test("örnekler bütün alanları kullanır ve duyurulan şemaya uyar", () => {
    const examples = EXAMPLES.filter(([tool]) => tool === name).map(([, args]) => ({
      ...args,
      ...(WRITE_TOOLS.includes(name) && newId()),
    }));
    expect([...new Set(examples.flatMap((args) => pathsIn(args)))].sort()).toEqual([...fieldsOf(announcedOf(name)).keys()].sort());
    const validator = z.fromJSONSchema(announcedOf(name));
    for (const args of examples) expect(validator.safeParse(args).error).toBeUndefined();
  });
});

/** Alanın tipi tek satırda: "low / medium / high", "sayı, 0'dan büyük, null olabilir". */
function typeText(field: Json): string {
  if (field.anyOf) {
    const options = [...new Set(field.anyOf.filter((option: Json) => option.type !== "null").map(typeText))];
    return options.join(" ya da ") + (field.anyOf.some((option: Json) => option.type === "null") ? ", null olabilir" : "");
  }
  if (field.enum) return field.enum.join(" / ");
  const names: Json = { integer: "tam sayı", number: "sayı", string: "metin", boolean: "true / false", array: "liste", object: "anahtar-değer" };
  const formats: Json = { date: "gün", "date-time": "zaman" };
  return formats[field.format] ?? names[field.type] ?? field.type;
}

test("docs/araclar.md Claude'un gördüğü metinlerle aynı", async () => {
  const sections = [...tools].map(([name, tool]) => {
    const required = new Set([...(tool.inputSchema.required ?? [])]);
    const rows = [...fieldsOf(tool.inputSchema)].map(([path, field]) => {
      const list = path.includes("[].") ? announcedOf(name).properties[path.split("[].")[0] ?? ""].items : undefined;
      const must = list ? list.required?.includes(path.split("[].")[1]) : required.has(path);
      return `| \`${path}\` | ${typeText(field)} | ${must ? "evet" : ""} | ${field.description ?? ""} |`;
    });
    const { readOnlyHint, destructiveHint } = tool.annotations;
    return [
      `## ${name}`,
      "",
      `**${tool.title}** · ${readOnlyHint ? "yalnızca okur" : destructiveHint ? "yazar, var olanı değiştirebilir" : "yazar, yalnızca ekler"}`,
      "",
      tool.description,
      "",
      ...(rows.length > 0 ? ["| Alan | Tip | Zorunlu | Açıklama |", "|---|---|---|---|", ...rows] : ["Girdisi yok."]),
      "",
    ].join("\n");
  });
  const document = [
    "# Claude'un gördüğü araçlar",
    "",
    "Bu dosyayı `tests/tools/catalog.test.ts` üretir, elle düzenlenmez. Metinler kodda değişince yenilemek için:",
    "`pnpm vitest run tests/tools/catalog.test.ts -u`.",
    "",
    "## Sunucu talimatı",
    "",
    INSTRUCTIONS,
    "",
    ...sections,
  ].join("\n");
  await expect(document).toMatchFileSnapshot("../../docs/araclar.md");
});

test("duyurulan şemaya uyan örneklerin hepsini servis kabul eder", async () => {
  for (const [name, args] of EXAMPLES) {
    const result = await call(name, { ...args, ...(WRITE_TOOLS.includes(name) && newId()) });
    expect(result, `${name}: ${result.text}`).toMatchObject({ isError: false });
  }
});
