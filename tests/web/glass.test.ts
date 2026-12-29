import { expect, test } from "vitest";
import { parseWhole } from "../../src/web/amount.ts";
import { formatLitres } from "../../src/web/format.ts";
import { filledRows } from "../../src/web/today/glass-rows.ts";

const target = { amount: 2000, type: "min" as const, valid_from: "2026-12-01" };
const filled = (total: number | null, percent: number | null = null) => filledRows({ total, target: percent === null ? null : target, target_percent: percent });

test("bardak hedefin yüzdesi kadar doludur; ucu ucuna boş ya da dolu görünmez", () => {
  expect(filled(1250, 63)).toBe(9);
  // Bir yudum bile en az bir satırdır, hedefe bir yudum kala en az bir satır boştur.
  expect(filled(1, 0)).toBe(1);
  expect(filled(1995, 99)).toBe(13);
  expect(filled(2000, 100)).toBe(14);
  expect(filled(5000, 250)).toBe(14);
});

test("hiç içilmemişse bardak boştur; hedef yokken içilmişse yarımdır", () => {
  expect(filledRows({ total: null, target, target_percent: null })).toBe(0);
  expect(filled(null)).toBe(0);
  expect(filled(1250)).toBe(7);
});

test("litre en çok iki basamaktır, aşağı yuvarlanır; içilmiş su 0 yazmaz", () => {
  expect([0, 250, 330, 1250, 2000, 12_250].map(formatLitres)).toEqual(["0", "0,25", "0,33", "1,25", "2", "12,25"]);
  expect(formatLitres(1995)).toBe("1,99");
  expect(formatLitres(3)).toBe("0,01");
});

test("mililitre kutusunda 1.250 bin iki yüz ellidir; küsurat ve yazı olduğu gibi gider", () => {
  expect(["250", " 1.250 ", "0,5", "", "çok"].map(parseWhole)).toEqual([250, 1250, 0.5, undefined, "çok"]);
});
