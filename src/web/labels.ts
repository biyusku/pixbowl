import type { Entry, Nutrient, NutrientSummary, Profile, Target } from "./api.ts";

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
 * Yanında çubuk ya da hücre olan satırdaki (dikkat listesi, ısı haritası) kısa adlar. Anahtar sunucunun besin anahtarıdır;
 * listede olmayan besin kendi adıyla yazılır. Ekran okuyucu her zaman adın tamamını okur.
 */
const SHORT_NAMES: Partial<Record<string, string>> = { omega3_epa_dha: "Omega-3" };
export const shortName = ({ key, name }: Pick<Nutrient, "key" | "name">) => SHORT_NAMES[key] ?? name;
/** Sahne kartının sütunu satırdan da dardır. */
const COLUMN_NAMES: Partial<Record<string, string>> = { carbs: "Karb." };
export const columnName = (nutrient: Pick<Nutrient, "key" | "name">) => COLUMN_NAMES[nutrient.key] ?? shortName(nutrient);

export const STATUSES: Record<NonNullable<NutrientSummary["status"]>, string | null> = {
  low: "eksik",
  neutral: null,
  met: "tamam",
  over: "aşıldı",
};

/** Hedef türleri: seçerken ve satırda. Ne demek oldukları sunucunun `TARGET_TYPE_MEANINGS`'indedir. */
export const TARGET_TYPES: Record<Target["type"], string> = { min: "En az", max: "En çok", around: "Yaklaşık" };
/** Cümle içinde: "en az". */
export const targetTypeText = (type: Target["type"]) => TARGET_TYPES[type].toLocaleLowerCase("tr");

export const PROFILE_FIELDS: Record<keyof Profile, string> = {
  birth_year: "Doğum yılı",
  sex: "Cinsiyet",
  height_cm: "Boy",
  weight_kg: "Kilo",
  activity_level: "Hareket",
  goal: "Amaç",
  time_zone: "Saat dilimi",
  day_start: "Gün başlangıcı",
};
export const SEXES: Record<NonNullable<Profile["sex"]>, string> = { male: "Erkek", female: "Kadın" };
