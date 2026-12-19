/** Claude'un gördüğü araç listesi: eksiksiz mi ve servislerin gerçekten kabul ettiğiyle aynı mı. */
import { beforeAll, describe, expect, test } from "vitest";
import * as z from "zod";
import { createEntriesInput, entryIdInput, listEntriesInput, updateEntryInput } from "../../src/server/services/entries.ts";
import { createFoodInput, searchFoodsInput, updateFoodInput } from "../../src/server/services/foods.ts";
import { updateProfileInput } from "../../src/server/services/profile.ts";
import { getSummaryInput } from "../../src/server/services/summary.ts";
import { getTargetsInput, setTargetsInput } from "../../src/server/services/targets.ts";
import { EXAMPLES, READ_TOOLS, WRITE_TOOLS } from "./examples.ts";
import { newId, startTools } from "./helpers.ts";

type Json = { [key: string]: any };

/** Aracın arkasındaki servis şeması ve aracın ona bilerek eklediği alanlar. */
const SERVICES: Record<string, { schema?: z.ZodObject; extra?: string[] }> = {
  get_meta: {},
  log_entries: { schema: createEntriesInput },
  update_entry: { schema: updateEntryInput },
  delete_entry: { schema: entryIdInput },
  restore_entry: { schema: entryIdInput },
  list_entries: { schema: listEntriesInput, extra: ["include_nutrients"] },
  get_summary: { schema: getSummaryInput },
  get_targets: { schema: getTargetsInput },
  set_targets: { schema: setTargetsInput },
  search_foods: { schema: searchFoodsInput, extra: ["include_nutrients"] },
  upsert_food: { schema: updateFoodInput },
  get_profile: {},
  update_profile: { schema: updateProfileInput },
};

/** Adı ve tipi (seçenek listesi, birimi adında) ne olduğunu söyleyen ya da araç açıklamasının anlattığı alanlar. */
const SELF_EVIDENT = new Set(
  "id entries targets meal name brand note limit offset birth_year sex height_cm weight_kg activity_level goal".split(" "),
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

test("tools/list birinci sürümün 13 aracını verir, kapsamına uygun işaretlerle", () => {
  expect([...tools.keys()].sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
  const destructive = ["delete_entry", "set_targets", "update_entry", "update_profile", "upsert_food"];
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
  for (const name of ["log_entries", "set_targets", "upsert_food"]) {
    expect(tools.get(name)?.description, name).toMatch(/energy kcal, protein g|get_meta/);
  }
  expect(tools.get("get_meta")?.description).toContain("birimleriyle");
});

describe.each(Object.entries(SERVICES))("%s: duyurulan şema ile servis ayrışmaz", (name, { schema, extra = [] }) => {
  test("alanlar, zorunluluklar ve seçenekler servis şemasıyla aynı", () => {
    const own = [...extra, ...(WRITE_TOOLS.includes(name) ? ["client_request_id"] : [])];
    const announced = fieldsOf(announcedOf(name));
    const service = schema ? (z.toJSONSchema(schema, { io: "input" }) as Json) : {};
    expect([...announced.keys()].filter((path) => !own.includes(path)).sort()).toEqual([...fieldsOf(service).keys()].sort());

    // upsert_food'da id yoksa yeni yiyecek eklenir; onun dışında zorunlu alanlar servisinkilerdir.
    const required = name === "upsert_food" ? [] : (service.required ?? []);
    expect((announcedOf(name).required ?? []).filter((field: string) => !own.includes(field)).sort()).toEqual([...required].sort());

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

test("yeni yiyecek de güncelleme de aynı alanları alır", () => {
  const { id: _id, ...update } = updateFoodInput.shape;
  expect(Object.keys(createFoodInput.shape).sort()).toEqual(Object.keys(update).sort());
});

test("duyurulan şemaya uyan örneklerin hepsini servis kabul eder", async () => {
  for (const [name, args] of EXAMPLES) {
    const result = await call(name, { ...args, ...(WRITE_TOOLS.includes(name) && newId()) });
    expect(result, `${name}: ${result.text}`).toMatchObject({ isError: false });
  }
});
