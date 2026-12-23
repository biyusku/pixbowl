import type { asClaude } from "../tests/browser/sample.ts";

type Claude = ReturnType<typeof asClaude>;
type NewEntry = Parameters<Claude["addEntries"]>[0];

/**
 * Küçük bir kütüphane ve dolu bir gün: aşılan, eksik, tutan, tahmin edilen ve verisi olmayan değerler birlikte.
 * Kahvede ve takviyede olmadığı bilinen makrolar 0 yazılır; yoksa günün makroları "eksik veri" görünürdü.
 */
export async function addSampleDay(claude: Claude, day: string) {
  const [seeds, , bread] = await claude.addFoods(
    {
      name: "Kabak çekirdeği",
      edible_ratio: 0.7,
      default_portion_g: 80,
      source: "database",
      nutrients_per_100g: { energy: 574, protein: 30, fat: 49, carbs: 15, fiber: 6.5, magnesium: 550, iron: 8, zinc: 7.6, potassium: 788, sodium: 18 },
    },
    { name: "Yoğurt", brand: "Sütaş", default_portion_g: 200, source: "label", nutrients_per_100g: { energy: 60, protein: 3.5, fat: 3, carbs: 4.7, calcium: 120 } },
    { name: "Tam buğday ekmeği", default_portion_g: 50, source: "label", nutrients_per_100g: { energy: 247, protein: 13, fat: 3.4, carbs: 41, fiber: 7, sodium: 450 } },
    { name: "Muz", default_portion_g: 120, source: "database", nutrients_per_100g: { energy: 89, protein: 1.1, carbs: 22.8, fiber: 2.6, potassium: 358, vitamin_c: 8.7, vitamin_b6: 0.37 } },
  );
  const add = (entry: object) => claude.addEntries({ source: "database", confidence: "medium", ...entry } as NewEntry);

  await add({
    eaten_at: `${day}T08:40:00+03:00`, meal: "breakfast", name: "Menemen, 2 yumurta", quantity_text: "1 tabak",
    nutrients: { energy: 310, protein: 16, fat: 23, carbs: 9, fiber: 2.5, vitamin_c: 60, vitamin_a: 420, vitamin_d: 2.2, vitamin_b12: 1.1, folate: 95, calcium: 90, iron: 2.6, potassium: 560, sodium: 640, choline: 300, vitamin_b6: 0.4 },
  });
  await add({ eaten_at: `${day}T08:40:00+03:00`, meal: "breakfast", food_id: bread?.id, grams: 100, source: "label", confidence: "high" });
  await add({
    eaten_at: `${day}T13:15:00+03:00`, meal: "lunch", name: "Soslu makarna", quantity_text: "1 paket", source: "label", confidence: "high",
    nutrients: { energy: 620, protein: 13.5, fat: 26, carbs: 82, fiber: 3, sodium: 1450 },
  });
  await add({ eaten_at: `${day}T16:00:00+03:00`, meal: "snack", food_id: seeds?.id, grams: 80, grams_basis: "with_shell", source: "weighed", confidence: "high" });
  await add({ eaten_at: `${day}T16:20:00+03:00`, meal: "snack", name: "Filtre kahve, 2 fincan", nutrients: { energy: 4, protein: 0.6, fat: 0, carbs: 0, fiber: 0, caffeine: 190, water: 480 } });
  await add({
    eaten_at: `${day}T19:30:00+03:00`, meal: "dinner", name: "Izgara somon ve salata", source: "photo_estimate", confidence: "low",
    nutrients: { energy: 480, protein: 38, fat: 31, carbs: 8, fiber: 3.5, omega3_epa_dha: 1900, vitamin_d: 13.4, vitamin_b12: 4.8, potassium: 900 },
  });
  await add({ eaten_at: day, meal: "supplement", name: "Magnezyum sitrat", quantity_text: "1 tablet", source: "label", confidence: "high", nutrients: { energy: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, magnesium: 100 } });
}
