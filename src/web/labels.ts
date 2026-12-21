import type { Entry, Nutrient, NutrientSummary } from "./api.ts";

/** Sabit seçeneklerin ekrandaki adları ve sırası. Sunucuda yeni bir seçenek eklenirse burası derlenmez. */
export const MEALS: Record<Entry["meal"], string> = {
  breakfast: "Kahvaltı",
  lunch: "Öğle",
  dinner: "Akşam",
  snack: "Ara öğün",
  supplement: "Takviye",
};

/** Öğün kutucuklarının zemin renkleri; simgeleri icons.tsx'te. */
export const MEAL_COLORS: Record<Entry["meal"], string> = {
  breakfast: "bg-meal-breakfast",
  lunch: "bg-meal-lunch",
  dinner: "bg-meal-dinner",
  snack: "bg-meal-snack",
  supplement: "bg-meal-supplement",
};

export const GROUPS: Record<Nutrient["group"], string> = {
  macro: "Kalori ve makrolar",
  vitamin: "Vitamin",
  mineral: "Mineral",
  brain: "Beyin",
  other: "Diğer",
};

/** Öne çıkan besin, ilk gruptaki ilk besindir (kalori). Adı koda yazılmaz, sırası veridir. */
export const leadOf = <T extends Pick<Nutrient, "group">>(nutrients: T[]) => nutrients.find(({ group }) => group === "macro");

/**
 * Dar yerdeki (sahne kartının sütunları, dikkat listesi) kısa adlar. Anahtar sunucunun besin anahtarıdır; listede olmayan besin
 * kendi adıyla yazılır. Ekran okuyucu her zaman adın tamamını okur.
 */
const SHORT_NAMES: Partial<Record<string, string>> = { carbs: "Karb.", omega3_epa_dha: "Omega-3" };
export const shortName = ({ key, name }: Pick<Nutrient, "key" | "name">) => SHORT_NAMES[key] ?? name;

export const STATUSES: Record<NonNullable<NutrientSummary["status"]>, string | null> = {
  low: "eksik",
  neutral: null,
  met: "tamam",
  over: "aşıldı",
};
