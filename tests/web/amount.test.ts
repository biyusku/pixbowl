import { describe, expect, test } from "vitest";
import { ambiguityOf, ambiguousFields, amountText, parseAmount } from "../../src/web/amount.ts";

describe("kutuya yazılan miktar", () => {
  test.each([
    ["12,5", 12.5],
    ["12.5", 12.5],
    [" 80 ", 80],
    ["0,25", 0.25],
    ["0.250", 0.25],
    ["1,250", 1.25],
    ["1250", 1250],
    ["", undefined],
  ])("%s → %s", (text, value) => {
    expect(parseAmount(text)).toBe(value);
    expect(ambiguityOf(text)).toBeUndefined();
  });

  test.each(["1.250", "12.500", "999.000"])("%s iki türlü okunur; iki yazımı da gösterip sorar", (text) => {
    const question = ambiguityOf(text);
    const whole = text.replace(".", "");
    const decimal = text.replace(".", ",");
    expect(question).toContain(text);
    expect(question).toContain(whole);
    expect(question).toContain(decimal);
    // Sorulmadan sunucuya sayı olarak gitmez.
    expect(parseAmount(text)).toBe(text);
  });

  test("sayı olmayan metin olduğu gibi gider, hatasını servis söyler", () => {
    expect(parseAmount("bir avuç")).toBe("bir avuç");
    expect(ambiguityOf("bir avuç")).toBeUndefined();
  });

  test("formdaki belirsiz kutular alanlarıyla döner", () => {
    expect(ambiguousFields({ grams: "1.250", "nutrients.energy": "12,5", "nutrients.iron": "3.200" })).toEqual({
      grams: expect.stringContaining("1,25"),
      "nutrients.iron": expect.stringContaining("3,2"),
    });
    expect(ambiguousFields({ grams: "12.5" })).toEqual({});
  });

  test("kutuya yazılan sayı aynı sayı olarak geri okunur", () => {
    for (const value of [12.5, 0.25, 1250, 3]) expect(parseAmount(amountText(value))).toBe(value);
  });
});
