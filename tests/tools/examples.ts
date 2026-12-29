import { freeEntry, libraryEntry, PUMPKIN_SEEDS } from "../services/helpers.ts";

/**
 * Her araca, boş veritabanında bu sırayla yapılan geçerli çağrılar (`client_request_id` hariç). Birlikte
 * araçların bütün alanlarını kullanırlar; yeni alan eklenince buraya da eklenmesini catalog testi ister.
 */
export const EXAMPLES: [tool: string, args: object][] = [
  ["get_meta", {}],
  ["upsert_foods", { foods: [{ ...PUMPKIN_SEEDS, brand: "Köy" }] }],
  ["upsert_foods", { foods: [{ id: 1, brand: null, verified: true, nutrients_per_100g: { sodium: null } }] }],
  ["search_foods", { query: "çekirdek", limit: 10, offset: 0, include_nutrients: true }],
  [
    "log_entries",
    {
      entries: [
        libraryEntry({ eaten_at: "2026-12-19T13:30:00+03:00", day: "2026-12-19", grams_basis: "with_shell" }),
        freeEntry({ quantity_text: "1 kase", note: "evde", grams: 300, nutrients: { energy: 180, iron: null } }),
        freeEntry({ name: "Ayran", meal: "supplement", source: "database", confidence: "low" }),
        libraryEntry({ grams: undefined, portions: 2 }),
      ],
    },
  ],
  [
    "update_entries",
    {
      entries: [
        { id: 1, grams: 60 },
        { id: 4, portions: 1.5 },
        {
          id: 2,
          eaten_at: "2026-12-18T23:15:00+03:00",
          day: "2026-12-19",
          meal: "dinner",
          name: "Ezogelin çorbası",
          grams: 250,
          grams_basis: "eaten",
          nutrients: { energy: 160, protein: null },
          quantity_text: null,
          source: "photo_estimate",
          confidence: "low",
          note: "lokantada",
        },
      ],
    },
  ],
  [
    "upsert_foods",
    {
      foods: [
        { name: "Magnezyum tableti", source: "label", default_portion_g: 1, nutrients_per_portion: { energy: 0, magnesium: 200 } },
        { name: "Çorba ve ayran", from_entries: [2, 3], default_portion_g: 500 },
        { name: "Yarım çorba ve ayran", from_entries: [2, 3], portions: 2, default_portion_g: 250 },
      ],
    },
  ],
  ["upsert_foods", { foods: [{ id: 2, removed: true }] }],
  ["delete_entry", { id: 1 }],
  ["restore_entry", { id: 1 }],
  [
    "list_entries",
    {
      date_from: "2026-12-01",
      date_to: "2026-12-31",
      meal: "snack",
      query: "cekirdek",
      include_deleted: true,
      include_nutrients: true,
      limit: 200,
      offset: 0,
    },
  ],
  [
    "log_water",
    {
      drinks: [
        { amount_ml: 250, drunk_at: "2026-12-19T13:30:00+03:00", day: "2026-12-19" },
        { amount_ml: 500, drunk_at: "2026-12-18" },
        { amount_ml: 330 },
      ],
    },
  ],
  ["log_water", { drinks: [{ amount_ml: 200 }], remove: [1] }],
  ["get_summary", {}],
  ["get_summary", { period: "week", date: "2026-12-19", nutrient_keys: ["energy", "protein"] }],
  ["get_targets", { date: "2026-12-19" }],
  [
    "set_targets",
    {
      targets: [
        { nutrient_key: "energy", amount: 2200, type: "min", valid_from: "2026-12-19" },
        { nutrient_key: "caffeine", amount: null, type: "max", valid_from: "2026-12-19" },
      ],
    },
  ],
  [
    "update_profile",
    {
      birth_year: 1996,
      sex: "female",
      height_cm: 165,
      weight_kg: 60,
      activity_level: "very_active",
      goal: "maintain",
      time_zone: "Europe/Istanbul",
      day_start: "05:00",
    },
  ],
  ["get_profile", {}],
];

export const WRITE_TOOLS = [
  "log_entries",
  "update_entries",
  "delete_entry",
  "restore_entry",
  "log_water",
  "set_targets",
  "upsert_foods",
  "update_profile",
];
export const READ_TOOLS = ["get_meta", "list_entries", "get_summary", "get_targets", "search_foods", "get_profile"];
