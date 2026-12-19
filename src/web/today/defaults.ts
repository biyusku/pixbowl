import { type Entry, type Food, type Meta, serverNow } from "../api.ts";

type Meal = Entry["meal"];

/** Öğünün yalnızca ilk seçimi; kullanıcı tek dokunuşla değiştirir. Saat sunucunun, dilim profilindir. */
export function likelyMeal({ time_zone }: Meta): Meal {
  const hour = new Intl.DateTimeFormat("en-US", { timeZone: time_zone, hour: "numeric", hourCycle: "h23" });
  const now = Number(hour.format(serverNow()));
  if (now >= 5 && now < 11) return "breakfast";
  if (now >= 11 && now < 16) return "lunch";
  if (now >= 18 && now < 22) return "dinner";
  return "snack";
}

/** Bugünün kaydı o anın zamanıyla gider ve gününü sunucu bulur; başka günün kaydı yalnızca o günün tarihiyle. */
export const timeFor = (date: string, { today }: Meta) => (date === today ? serverNow().toISOString() : date);

/** Kaynağın izin verdiği en yüksek güven. Tahmin kaynağından gelen değer, gram tartılmış olsa da tahmindir. */
const CONFIDENCE: Record<Food["source"], Entry["confidence"]> = {
  weighed: "high",
  label: "high",
  database: "medium",
  photo_estimate: "low",
  general_estimate: "low",
};

export const confidenceOf = ({ source, verified }: Pick<Food, "source" | "verified">) =>
  verified ? "high" : CONFIDENCE[source];
