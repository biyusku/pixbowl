import { expect, test } from "vitest";
import * as z from "zod";
import { ServiceError } from "../../src/server/services/errors.ts";
import { isoDate, oneOf, parseInput, positiveNumber, requiredText, strictObject } from "../../src/server/services/input.ts";
import { problemsOf } from "./helpers.ts";

const item = strictObject({
  grams: positiveNumber,
  meal: oneOf(["lunch", "dinner"]).optional(),
  day: isoDate.optional(),
  name: requiredText(10).optional(),
  tags: z.array(z.string("metin olmalı")).optional(),
});
const batch = strictObject({ entries: z.array(item, "liste olmalı") });
const problems = (input: unknown) => problemsOf(() => parseInput(batch, input));

test("hata kaydın sırasını, alanını, gelen değeri ve bekleneni taşır", async () => {
  expect(await problems({ entries: [{ grams: 10 }, { grams: -5 }] })).toEqual([
    {
      position: 2,
      field: "grams",
      received: -5,
      expected: "pozitif sayı olmalı",
      message: "2. kayıt: grams pozitif sayı olmalı, gelen: -5",
    },
  ]);
});

test("tek kayıtlık girdide sıra yoktur", async () => {
  expect((await problemsOf(() => parseInput(item, { grams: -5 })))[0]?.message).toBe("grams pozitif sayı olmalı, gelen: -5");
});

test.each([
  ["eksik alan", {}, "1. kayıt: grams pozitif sayı olmalı, gelen: yok"],
  ["metin olarak sayı", { grams: "80" }, '1. kayıt: grams pozitif sayı olmalı, gelen: "80"'],
  ["seçenek dışı", { grams: 1, meal: "öğle" }, '1. kayıt: meal şunlardan biri olmalı: lunch, dinner, gelen: "öğle"'],
  ["olmayan gün", { grams: 1, day: "2026-02-30" }, '1. kayıt: day YYYY-AA-GG biçiminde gerçek bir tarih olmalı, gelen: "2026-02-30"'],
  ["boşluktan oluşan metin", { grams: 1, name: "  " }, '1. kayıt: name 1 ile 10 karakter arasında metin olmalı, gelen: "  "'],
  ["yanlış yazılmış alan", { grams: 1, gram: 2 }, "1. kayıt: gram bilinmeyen alan; geçerli alanlar: grams, meal, day, name, tags, gelen: 2"],
  ["iç içe liste", { grams: 1, tags: ["a", 5] }, "1. kayıt: tags.1 metin olmalı, gelen: 5"],
])("%s", async (_name, entry, message) => {
  expect((await problems({ entries: [entry] })).map((item) => item.message)).toEqual([message]);
});

test("bütün hatalar bir seferde döner", async () => {
  expect(await problems({ entries: [{ grams: 0 }, { grams: 1 }, { grams: -1, meal: "x" }] })).toHaveLength(3);
  expect((await problems({ entries: "x" }))[0]).toMatchObject({ position: null, field: "entries", expected: "liste olmalı" });
  expect((await problems(null))[0]).toMatchObject({ field: "girdi", expected: "nesne olmalı" });
});

test("uzun değer mesajda kısaltılır", async () => {
  const error = new ServiceError("invalid_input", await problems({ entries: "x".repeat(5000) }));
  expect(error.message.length).toBeLessThan(200);
});
