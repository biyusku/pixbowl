import { expect, test } from "vitest";
import { SEED_NUTRIENTS } from "../../src/server/db/seed.ts";
import { compareToTarget, metRangeOf } from "../../src/server/services/status.ts";
import { COVERAGE, REPLY, SAMPLE_DAY } from "../../src/web/intro/sample.ts";

// Tanıtımdaki örnek gün elle yazılı; site gerçek bir günü nasıl gösteriyorsa öyle olmalı.

test("örnek günün adları, birimleri, yüzdeleri ve durumları sunucunun kurallarıyla aynıdır", () => {
  expect(SAMPLE_DAY.nutrients.map(({ key }) => key)).toEqual(SEED_NUTRIENTS.filter(({ group }) => group === "macro").map(({ key }) => key));
  for (const nutrient of SAMPLE_DAY.nutrients) {
    expect(nutrient).toMatchObject(SEED_NUTRIENTS.find(({ key }) => key === nutrient.key)!);
    const { percent, status } = compareToTarget(nutrient.total!, nutrient.target!);
    expect([nutrient.target_percent, nutrient.status, nutrient.met_range], nutrient.name).toEqual([percent, status, metRangeOf(nutrient.target)]);
  }
});

test("yazılarda geçen sayılar da doğrudur", () => {
  expect(COVERAGE).toContain(`${SEED_NUTRIENTS.length} besin`);
  expect(REPLY).toContain(`%${SAMPLE_DAY.nutrients.find(({ key }) => key === "protein")!.target_percent}’i`);
});
