import { ACTIVITY, GOAL } from "../../server/services/profile-options.ts";
import type { Change, Nutrient, Target } from "../api.ts";
import { ASSISTANTS } from "../assistants.ts";
import { addDays, dayInSentence, formatAmount, formatDay, shortDay } from "../format.ts";
import { MEALS, PROFILE_FIELDS, SEXES, targetTypeText } from "../labels.ts";

/*
 * Bir değişikliğin Türkçesi. Neyin değiştiğini, hangi alanın öne çıktığını ve yuvarlamayı sunucu söyler;
 * burada yalnızca yazıya dökülür. Cümlenin öznesi işi yapandır: "Claude ekledi", "Sen düzelttin".
 */

type Value = Change["changed"][number]["after"];
type TargetValue = Pick<Target, "amount" | "type"> | null;
type Nutrients = Pick<Nutrient, "key" | "name" | "unit">[];

/** Alanların adı, ayrıntı penceresinde. Besinler kendi adıyla yazılır. */
const FIELDS: Record<string, string> = {
  grams: "Miktar",
  edible_grams: "Yenen",
  meal: "Öğün",
  day: "Gün",
  time: "Saat",
  quantity_text: "Miktar notu",
  name: "Ad",
  grams_basis: "Tartılan",
  note: "Not",
  confidence: "Güven",
  source: "Kaynak",
  default_portion_g: "Porsiyon",
  brand: "Marka",
  aliases: "Öteki adlar",
  verified: "Doğrulandı",
  target: "Hedef",
  valid_from: "Başlangıç",
  amount_ml: "Miktar",
  ...PROFILE_FIELDS,
};

/** Seçeneklerin adları. Tanınmayan seçenek olduğu gibi yazılır, satır kaybolmaz. */
const named = (options: Record<string, { name: string }>) =>
  Object.fromEntries(Object.entries(options).map(([key, { name }]) => [key, name]));
const OPTIONS: Record<string, Record<string, string>> = {
  meal: MEALS,
  grams_basis: { eaten: "Yenen kısım", with_shell: "Kabuğuyla" },
  confidence: { low: "Düşük", medium: "Orta", high: "Yüksek" },
  source: {
    weighed: "Tartı",
    label: "Etiket",
    database: "Veritabanı",
    photo_estimate: "Fotoğraftan tahmin",
    general_estimate: "Genel tahmin",
  },
  sex: SEXES,
  activity_level: named(ACTIVITY),
  goal: named(GOAL),
};

const UNITS: Record<string, string> = { grams: "g", edible_grams: "g", default_portion_g: "g", weight_kg: "kg", height_cm: "cm", amount_ml: "ml" };
/** Uzun olabilen metinler: dar sütuna sığmaz, pencerede kendi satırlarında yazılır; satırda metnin kendisi yazmaz. */
const LONG_TEXTS = new Set(["name", "note", "quantity_text", "aliases", "brand"]);
export const isLongText = (field: string) => LONG_TEXTS.has(field);

const nutrientOf = (field: string, nutrients: Nutrients) =>
  field.startsWith("nutrients.") ? nutrients.find(({ key }) => `nutrients.${key}` === field) : undefined;

export const fieldName = (field: string, nutrients: Nutrients) => nutrientOf(field, nutrients)?.name ?? FIELDS[field] ?? field;

type Context = { nutrients: Nutrients; today: string; unit: Change["subject"]["unit"] };

/** Alanın değeri, pencerede yazıldığı gibi. Bilinmeyen değer 0 değil "bilinmiyor"dur; yazılmamış metin "yok"tur. */
export function valueText(field: string, value: Value, { nutrients, today, unit }: Context): string {
  if (field === "target") return targetText(value as TargetValue, unit) ?? "Hedef yok";
  if (value === null) return isLongText(field) ? "yok" : "bilinmiyor";
  if (typeof value === "boolean") return value ? "Evet" : "Hayır";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "number") {
    const amountUnit = nutrientOf(field, nutrients)?.unit ?? UNITS[field];
    // Yıl basamaklara ayrılmaz: "1.990" değil "1990".
    return amountUnit ? formatAmount(value, amountUnit) : String(value);
  }
  if (field === "day" || field === "valid_from") return shortDay(value as string, today);
  return OPTIONS[field]?.[value as string] ?? String(value);
}

/** "En çok 2.000 mg"; hedef yoksa yok. */
function targetText(target: TargetValue, unit: string | null): string | undefined {
  return target ? upperFirst(`${targetTypeText(target.type)} ${formatAmount(target.amount, unit ?? "")}`.trim()) : undefined;
}

const upperFirst = (text: string) => text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);
/** Cümle içinde: "kalori", "omega-3 (EPA+DHA)"; "C vitamini" ve "B12" olduğu gibi kalır. */
const lowerFirst = (text: string) => (/^\p{Lu}[\p{Ll}]/u.test(text) ? text.charAt(0).toLocaleLowerCase("tr") + text.slice(1) : text);

/** Neyin değiştiği: kaydın ya da yiyeceğin adı, "Su, 250 ml", "Sodyum hedefi", "Profil". */
export function titleOf({ entity, subject: { name }, values }: Change): string {
  if (entity === "profile") return "Profil";
  if (entity === "target") return `${name} hedefi`;
  const amount = values.find(({ field }) => field === "amount_ml")?.value;
  return typeof amount === "number" ? `${name}, ${formatAmount(amount, UNITS.amount_ml!)}` : (name ?? "Adsız");
}

export type ActionIcon = "add" | "edit" | "remove" | "back";

/** Değişiklikten önceki ve sonraki hedef. Önceki yalnızca günlükte varsa bilinir; yoksa uydurulmaz. */
function targetsIn({ changed, values }: Change): { before?: TargetValue; after?: TargetValue } {
  const change = changed.find(({ field }) => field === "target");
  if (change) return { before: change.before as TargetValue, after: change.after as TargetValue };
  const value = values.find(({ field }) => field === "target");
  return value ? { after: value.value as TargetValue } : {};
}

/** İşin adı ve simgesi. Fiil "o" kipindedir; işi kullanıcı yaptıysa sonuna "n" gelir. */
function deedOf(change: Change): { verb: string; icon: ActionIcon } {
  const { entity, action } = change;
  if (entity === "target") {
    const { before, after } = targetsIn(change);
    if (after === null) return { verb: "kaldırdı", icon: "remove" };
    return { verb: after && !before ? "koydu" : "değiştirdi", icon: "edit" };
  }
  if (action === "create") return { verb: entity === "food" ? "yiyeceklerine ekledi" : "ekledi", icon: "add" };
  if (action === "delete") return { verb: entity === "food" ? "yiyeceklerinden çıkardı" : "sildi", icon: "remove" };
  if (action === "restore") return { verb: "geri getirdi", icon: "back" };
  return { verb: entity === "profile" ? "değiştirdi" : "düzeltti", icon: "edit" };
}

export const iconOf = (change: Change) => deedOf(change).icon;

/** "Claude ekledi", "ChatGPT ekledi", "Sen düzelttin". */
export function whoDidWhat(change: Change): string {
  const { verb } = deedOf(change);
  return change.actor === "manual" ? `Sen ${verb}n` : `${ASSISTANTS[change.actor].name} ${verb}`;
}

/** Satırın cümlesi: "Sen düzelttin: 200 g yerine 250 g". Sonunda nokta yoktur. */
export function sentenceOf(change: Change, nutrients: Nutrients, today: string): string {
  const context = { nutrients, today, unit: change.subject.unit };
  const detail = change.entity === "target" ? targetDetail(change, today) : change.action === "create" ? createDetail(change, context) : leadDetail(change, context);
  return detail ? `${whoDidWhat(change)}: ${detail}` : whoDidWhat(change);
}

function targetDetail(change: Change, today: string): string {
  const { unit, day } = change.subject;
  const { before, after } = targetsIn(change);
  const [old, current] = [before, after].map((target) => lowerFirst(targetText(target ?? null, unit) ?? ""));
  const amounts = old && current ? `${old} yerine ${current}` : current;
  // Hedef işin yapıldığı günden başlıyorsa söylenmez; başka bir günse o gün bilinmeden cümle yanıltır.
  const start = day !== null && day !== change.day && `${dayInSentence(day, today, "from")} başlayarak`;
  return [amounts, start].filter(Boolean).join(", ");
}

/** Eklenen kayıtta öğün ve miktar: "öğle, 200 g". Yiyecekte ayrıntı yoktur. */
function createDetail({ entity, values }: Change, context: Context): string {
  if (entity !== "entry") return "";
  const text = (field: string) => {
    const found = values.find((item) => item.field === field);
    return found && valueText(field, found.value, context);
  };
  return [lowerFirst(text("meal") ?? ""), text("grams") ?? text("quantity_text")].filter(Boolean).join(", ");
}

/** Metni satıra sığmayan ya da öncesi sonrası bir şey söylemeyen alan: yalnızca neyin değiştiği. */
const OBJECTS: Record<string, string> = {
  name: "adını",
  note: "notunu",
  quantity_text: "miktar notunu",
  brand: "markasını",
  aliases: "öteki adlarını",
  source: "kaynağını",
  confidence: "güven düzeyini",
  verified: "doğrulanma işaretini",
  grams_basis: "neyin tartıldığını",
};
/** Değeri tek başına anlaşılan alan adıyla yazılmaz: "200 g yerine 250 g", "öğle yerine akşam". */
const SELF_EVIDENT = new Set(["grams", "meal", "day"]);

/** Birden çok alan değişse de yalnızca ilki, sunucunun en anlamlı saydığı, yazılır; gerisi penceredir. */
function leadDetail({ changed: [lead] }: Change, context: Context): string {
  if (!lead) return "";
  const { field, before, after } = lead;
  if (OBJECTS[field]) return OBJECTS[field];
  const text = (value: Value) => {
    const written = valueText(field, value, context);
    return OPTIONS[field] ? lowerFirst(written) : written;
  };
  const name = SELF_EVIDENT.has(field) && before !== null && after !== null ? "" : `${lowerFirst(fieldName(field, context.nutrients))} `;
  // İlk kez doldurulan alanın öncesi bir şey söylemez: "kilo 78 kg".
  return before === null ? `${name}${text(after)}` : `${name}${text(before)} yerine ${text(after)}`;
}

/** Günün başlığı: "Bugün", "Dün", sonra tarih. Hangi günün bugün olduğunu sunucu söyler. */
export function dayHeading(day: string, today: string): string {
  if (day === today) return "Bugün";
  return day === addDays(today, -1) ? "Dün" : formatDay(day, today);
}

/** Pencerenin ilk satırı: "Sen düzelttin, bugün 14:20". */
export function whoAndWhen(change: Change, today: string): string {
  const { day, time } = change;
  const date = day === today || day === addDays(today, -1) ? dayHeading(day, today).toLocaleLowerCase("tr") : shortDay(day, today);
  return `${whoDidWhat(change)}, ${date} ${time}`;
}
