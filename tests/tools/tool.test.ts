import { expect, test, vi } from "vitest";
import * as z from "zod";
import { addTool } from "../../src/server/mcp/tool.ts";
import { notFound } from "../../src/server/services/errors.ts";
import { isoDate, oneOf, positiveNumber, requiredText, strictObject, zonedTime } from "../../src/server/services/input.ts";
import { startTools } from "./helpers.ts";

const input = {
  entries: z
    .array(
      strictObject({
        grams: positiveNumber.describe("Tartılan gram"),
        meal: oneOf(["lunch", "dinner"]),
        name: requiredText(20).nullish(),
        nutrients: z.record(z.string(), z.number()).optional(),
      }),
    )
    .max(100),
  date: isoDate.optional().describe("Verilmezse bugün"),
  at: z.union([...zonedTime, z.iso.date()]).optional(),
};

const start = (run: (args: unknown) => { ok: boolean }) =>
  startTools((server) => {
    addTool(server, "try", {
      scope: "nutrition:read",
      title: "Deneme",
      description: "Yalnızca testte vardır",
      input,
      output: z.object({ ok: z.boolean() }),
      run,
    });
  });

test("duyurulan şema bütün alanları, seçenekleri ve açıklamaları gösterir, gereksiz ayrıntıyı taşımaz", async () => {
  const { client } = await start(() => ({ ok: true }));
  const { tools } = await client.listTools();
  expect(tools[0]?.inputSchema).toEqual({
    type: "object",
    properties: {
      entries: {
        maxItems: 100,
        type: "array",
        items: {
          type: "object",
          properties: {
            grams: { type: "number", exclusiveMinimum: 0, maximum: 1_000_000, description: "Tartılan gram" },
            meal: { type: "string", enum: ["lunch", "dinner"] },
            name: { anyOf: [{ type: "string", minLength: 1, maxLength: 20 }, { type: "null" }] },
            nutrients: { type: "object", additionalProperties: { type: "number" } },
          },
          required: ["grams", "meal"],
          additionalProperties: false,
        },
      },
      date: { type: "string", format: "date", description: "Verilmezse bugün" },
      at: { anyOf: [{ type: "string", format: "date-time" }, { type: "string", format: "date" }] },
    },
    required: ["entries"],
    additionalProperties: false,
  });
});

test("geçersiz girdi, servisin iletisi ve yapısıyla araç hatası olarak döner; araç çalışmaz", async () => {
  let runs = 0;
  const { call } = await start(() => ({ ok: ++runs > 0 }));
  const good = { grams: 80, meal: "lunch" };

  expect(await call("try", { entries: [good, { ...good, grams: -5 }] })).toEqual({
    isError: true,
    text: "2. kayıt: grams pozitif sayı olmalı, gelen: -5",
    data: {
      code: "invalid_input",
      problems: [
        {
          position: 2,
          field: "grams",
          received: -5,
          expected: "pozitif sayı olmalı",
          message: "2. kayıt: grams pozitif sayı olmalı, gelen: -5",
        },
      ],
      omitted_problems: 0,
    },
  });
  expect((await call("try", { entries: [good], tarih: "dün" })).text).toBe(
    'tarih bilinmeyen alan; geçerli alanlar: entries, date, at, gelen: "dün"',
  );
  expect(runs).toBe(0);
  expect(await call("try", { entries: [good] })).toEqual({ isError: false, text: '{"ok":true}', data: { ok: true } });
});

test("yazan araç client_request_id ister, onu girdiden ayırıp bağlama koyar; işlemi yapan hep claude'dur", async () => {
  const runs: unknown[] = [];
  const { client, call } = await startTools((server) => {
    for (const destructive of [true, false]) {
      addTool(server, destructive ? "overwrite" : "append", {
        scope: "nutrition:write",
        destructive,
        title: "Deneme",
        description: "Yalnızca testte vardır",
        input: { note: requiredText(20) },
        output: z.object({ ok: z.boolean() }),
        run: (args, context) => {
          runs.push([args, context]);
          return { ok: true };
        },
      });
    }
  });
  expect(await call("append", { note: "a" })).toMatchObject({
    isError: true,
    text: "client_request_id 1 ile 200 karakter arasında metin olmalı, gelen: yok",
  });
  expect((await call("append", { note: "a", client_request_id: "k1", actor: "manual" })).data.problems).toMatchObject([
    { field: "actor", expected: "bilinmeyen alan; geçerli alanlar: client_request_id, note" },
  ]);
  expect(runs).toEqual([]);
  await call("append", { note: "a", client_request_id: "k1" });
  expect(runs).toEqual([[{ note: "a" }, { actor: "claude", client_request_id: "k1" }]]);

  const { tools } = await client.listTools();
  const common = { readOnlyHint: false, idempotentHint: true, openWorldHint: false };
  expect(tools.map((tool) => tool.annotations)).toEqual([
    { ...common, destructiveHint: true },
    { ...common, destructiveHint: false },
  ]);
  expect(tools[0]?.inputSchema.required).toEqual(["client_request_id", "note"]);
});

test("araç içinde servisten gelen hata kendi koduyla döner", async () => {
  const { call } = await start(() => {
    throw notFound("kayıt", "id", 7);
  });
  expect(await call("try", { entries: [] })).toMatchObject({
    isError: true,
    text: "id var olan bir kayıt olmalı, gelen: 7",
    data: { code: "not_found", problems: [{ field: "id", received: 7 }] },
  });
});

test.each([
  ["istisna", () => {
    throw new Error("insert into entries values ('gizli kebap') /home/app/data.db", {
      cause: Object.assign(new TypeError("gizli kebap: postgres://ad:parola@sunucu/veri"), { code: "53100" }),
    });
  }],
  ["şemaya uymayan çıktı", () => ({ ok: "gizli kebap" }) as unknown as { ok: boolean }],
] as const)("beklenmeyen %s istemciye ve günlüğe ayrıntı sızdırmaz", async (_name, run) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { call } = await start(run);
  const result = await call("try", { entries: [] });
  expect(result).toMatchObject({ isError: true, data: { code: "internal_error" } });
  expect(result.text).toContain("beklenmeyen bir hata");
  expect(JSON.stringify(result)).not.toMatch(/gizli|insert|parola|53100|tool\.ts/);
  const logged = log.mock.calls.flat().join("\n");
  log.mockRestore();
  expect(logged).toContain('"event":"tool_error","tool":"try"');
  expect(logged).toContain("tool.ts");
  expect(logged).not.toMatch(/gizli|insert/);
});

test("çok sayıda ya da çok uzun sorun yanıtı şişirmez", async () => {
  const { call } = await start(() => ({ ok: true }));
  const entries = Array.from({ length: 100 }, () => ({ grams: "x".repeat(2000), meal: "y".repeat(2000), ["z".repeat(2000)]: 1 }));
  const { text, data } = await call("try", { entries });
  expect(data.problems).toHaveLength(20);
  expect(data.omitted_problems).toBe(280);
  expect(text).toMatch(/\nve 280 sorun daha$/);
  expect(text.length + JSON.stringify(data).length).toBeLessThan(50_000);
});
