import type { ACTIVITY_LEVELS, GOALS } from "../db/nutrition-schema.ts";

/*
 * Hareket düzeyi ve amaç: katsayısı (kararlar.md, veri modeli kararları 6. madde; kullanıcı onayı
 * bekliyor), adı ve ne demek olduğu. Tek yeri burasıdır: öneri katsayıyı, `update_profile` aracı ile
 * sitedeki seçim listesi açıklamayı buradan alır. Site de yüklediği için veritabanına bağlanmaz.
 */
type Option = { factor: number; name: string; meaning: string };

export const ACTIVITY: Record<(typeof ACTIVITY_LEVELS)[number], Option> = {
  sedentary: { factor: 1.2, name: "Hareketsiz", meaning: "düzenli hareket yok" },
  light: { factor: 1.375, name: "Az hareketli", meaning: "haftada 1–3 gün hareket" },
  moderate: { factor: 1.55, name: "Orta hareketli", meaning: "haftada 3–5 gün hareket" },
  active: { factor: 1.725, name: "Hareketli", meaning: "haftada 6–7 gün hareket" },
  very_active: { factor: 1.9, name: "Çok hareketli", meaning: "her gün ağır çalışma" },
};

const LOSE = 0.85;
const GAIN = 1.1;
export const GOAL: Record<(typeof GOALS)[number], Option> = {
  lose: { factor: LOSE, name: "Kilo vermek", meaning: `günlük harcamanın %${Math.round((1 - LOSE) * 100)} altı` },
  maintain: { factor: 1, name: "Kiloyu korumak", meaning: "günlük harcama kadar" },
  gain: { factor: GAIN, name: "Kilo almak", meaning: `günlük harcamanın %${Math.round((GAIN - 1) * 100)} üstü` },
};

const list = (options: Record<string, Option>, text: (option: Option) => string) =>
  Object.entries(options).map(([key, option]) => `${key} ${text(option)}`).join(", ");

/** Araç açıklaması için: "sedentary düzenli hareket yok, light haftada…" */
export const ACTIVITY_MEANING = list(ACTIVITY, ({ meaning }) => meaning);
export const GOAL_MEANING = list(GOAL, ({ name, meaning }) => `${name.toLocaleLowerCase("tr")} (${meaning})`);
