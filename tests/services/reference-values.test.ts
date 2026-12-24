import { expect, test } from "vitest";
import { SEED_NUTRIENTS } from "../../src/server/db/seed.ts";
import { referenceValues } from "../../src/server/services/reference-values.ts";
import { suggestFor } from "../../src/server/services/suggestion.ts";

// docs/parca-5c.md'deki tablo, oradaki yazımıyla. Kodla aynı biçimde tutulmaz ki aynı yanlışı taşımasın.
const TABLE = `
fiber        | 38   | 38   | 30   | 30   | 25   | 25   | 21   | 21
vitamin_c    | 90   | 90   | 90   | 90   | 75   | 75   | 75   | 75
vitamin_a    | 900  | 900  | 900  | 900  | 700  | 700  | 700  | 700
vitamin_d    | 15   | 15   | 15   | 20   | 15   | 15   | 15   | 20
vitamin_b6   | 1.3  | 1.3  | 1.7  | 1.7  | 1.3  | 1.3  | 1.5  | 1.5
calcium      | 1000 | 1000 | 1000 | 1200 | 1000 | 1000 | 1200 | 1200
iron         | 8    | 8    | 8    | 8    | 18   | 18   | 8    | 8
magnesium    | 400  | 420  | 420  | 420  | 310  | 320  | 320  | 320
zinc         | 11   | 11   | 11   | 11   | 8    | 8    | 8    | 8
potassium    | 3400 | 3400 | 3400 | 3400 | 2600 | 2600 | 2600 | 2600
choline      | 550  | 550  | 550  | 550  | 425  | 425  | 425  | 425`;
const SAME = { vitamin_e: 15, folate: 400, vitamin_b12: 2.4, omega3_epa_dha: 250, sodium: 2300, caffeine: 400 };

/** Sekiz grup, tablodaki sütun sırasıyla; iki uçtaki yaşları da. */
const GROUPS = [
  ["male", 19, 30], ["male", 31, 50], ["male", 51, 70], ["male", 71, 126],
  ["female", 19, 30], ["female", 31, 50], ["female", 51, 70], ["female", 71, 126],
] as const;

test.each(GROUPS.map((group, column) => [...group, column] as const))("%s %i–%i yaş: 17 değer tablodakidir", (sex, first, last, column) => {
  const cells = TABLE.trim().split("\n").map((line) => line.split("|").map((cell) => cell.trim()));
  const expected = { ...SAME, ...Object.fromEntries(cells.map(([key, ...values]) => [key, Number(values[column])])) };
  for (const age of [first, last]) {
    const values = referenceValues(sex, age);
    expect(Object.fromEntries(values.map(({ nutrient_key, amount }) => [nutrient_key, amount])), `${age}`).toEqual(expected);
    expect(values).toHaveLength(17);
    expect(values.filter(({ type }) => type === "max").map(({ nutrient_key }) => nutrient_key)).toEqual(["sodium", "caffeine"]);
  }
});

test("18 yaş 19–30'un değerlerini alır; anahtarlar besin listesindendir ve onun sırasındadır", () => {
  for (const sex of ["male", "female"] as const) expect(referenceValues(sex, 18)).toEqual(referenceValues(sex, 19));
  const order = SEED_NUTRIENTS.map(({ key }) => key);
  const keys = referenceValues("male", 25).map(({ nutrient_key }) => nutrient_key);
  expect(keys).toEqual(order.filter((key) => keys.includes(key)));
});

test("yaş profildeki yıldan, kişinin kendi gününe göre çıkar", () => {
  const profile = { birth_year: 1996, sex: "female", height_cm: 165, weight_kg: 60, activity_level: "light", goal: "maintain", time_zone: "Europe/Istanbul", day_start: "04:00" } as const;
  const magnesium = (at: string) => suggestFor(profile, new Date(at)).reference_values?.find(({ nutrient_key }) => nutrient_key === "magnesium")?.amount;
  // 31 Aralık'ı 1 Ocak'a bağlayan gece, gün 04:00'te başlar: 30 yaş, sonra 31.
  expect(magnesium("2027-01-01T00:59:00Z")).toBe(310);
  expect(magnesium("2027-01-01T01:00:00Z")).toBe(320);
});
