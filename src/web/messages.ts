import type { Problem, Warning } from "../server/services/errors.ts";
import { PROFILE_FIELDS } from "./labels.ts";

/*
 * Servisin sorunlarını ve uyarılarını kullanıcının dilinde söyler. Kuralı servis koyar ve doğrular; burada
 * yalnızca beklenenin ("pozitif sayı olmalı") düz Türkçesi seçilir. Kayıt sırası, alanın koddaki adı,
 * gelen değer ve "null" gibi sözcükler kullanıcıya görünmez. Tanınmayan bir sorun genel bir cümleyle
 * söylenir: servisin metni değişirse ileti makine diline dönmez, yalnızca ayrıntısını yitirir.
 */

type NutrientNames = { key: string; name: string; unit: string }[];

const numbers = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 10 });
const dates = new Intl.DateTimeFormat("tr-TR", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
const dateText = (day: string) => dates.format(new Date(`${day}T00:00:00Z`));
const isBlank = (value: unknown) => value === null || (typeof value === "string" && value.trim() === "");

/** Kutusu bulunamayan sorunun başına gelen alan adı. */
const FIELDS: Record<string, string> = {
  name: "Ad",
  grams: "Gram",
  portions: "Porsiyon",
  grams_basis: "Kabuğuyla tartım",
  meal: "Öğün",
  eaten_at: "Gün",
  drunk_at: "Gün",
  amount_ml: "Miktar",
  day: "Kaydın günü",
  quantity_text: "Miktar",
  food_id: "Yiyecek",
  confidence: "Tahmin işareti",
  note: "Not",
  amount: "Miktar",
  type: "Tür",
  valid_from: "Başlangıç",
  ...PROFILE_FIELDS,
};

/** Bilinen beklentiler ve düz Türkçeleri. Sıra önemlidir: ilk eşleşen kullanılır. */
const RULES: [RegExp, (match: RegExpMatchArray, problem: Problem) => string][] = [
  [/^1 ile (\d+) karakter arasında metin olmalı$/, ([, max], { received }) =>
    isBlank(received) ? "Boş bırakılamaz." : `En çok ${max} karakter olabilir.`],
  [/^sıfır ya da pozitif sayı olmalı/, () => "Sıfır ya da daha büyük bir sayı yaz; bilmiyorsan boş bırak."],
  [/^pozitif sayı olmalı$/, (_, { received }) => (isBlank(received) ? "Boş bırakılamaz." : "Sıfırdan büyük bir sayı yaz.")],
  [/^ya da portions food_id ile birlikte verilmeli$/, () => "Boş bırakılamaz; sıfırdan büyük bir sayı yaz."],
  [/^nutrients ile birlikte verilmeli$/, () => "Boş bırakılamaz."],
  [/^en az bir besinin miktarını içermeli$/, () => "En az bir besinin değerini yaz; olmadığını bildiğine 0 yazabilirsin."],
  [/en az bir alan içermeli$/, () => "Değişen bir şey yok."],
  [/^en fazla (\d+) olmalı$/, ([, max]) => `En çok ${numbers.format(Number(max))} olabilir.`],
  [/^hesaplanan besinleri/, () => "Bu miktarla değerler olamayacak kadar büyük çıkıyor; miktarı denetle."],
  [/^hesaplanan gramı/, () => "Bu kadar porsiyon olamayacak bir ağırlık ediyor; miktarı denetle."],
  [/^verilemez, yiyeceğin porsiyonu tanımlı değil/, () => "Bu yiyeceğin porsiyonu artık yok; Gram’ı seçip gramını yaz."],
  [/^(serbest kayıtta )?eaten olmalı/, () => "Bu kaydın kabuklu ağırlığı hesaplanamıyor; yenen miktarı yaz."],
  [/^şunlardan biri olmalı/, () => "Seçeneklerden birini seç."],
  [/^YYYY-AA-GG biçiminde/, () => "Geçerli bir gün seç."],
  [/^saat dilimli ISO 8601/, () => "Geçerli bir gün ve saat seç."],
  [/^(\d{4}-\d{2}-\d{2}) ile (\d{4}-\d{2}-\d{2}) arasında bir (gün|tarih) olmalı$/, ([, from = "", to = ""]) =>
    `${dateText(from)} ile ${dateText(to)} arasında bir gün seç.`],
  [/^(yendiği|içildiği) takvim gününden/, ([, done]) => `Kayıt, ${done} günden en çok bir gün önceye ya da sonraya yazılabilir.`],
  [/^(eaten|drunk)_at ile aynı gün olmalı/, () => "Saat boşken kayıt seçtiğin güne yazılır; başka gün için günü değiştir."],
  [/^(\d+) ile (\d+) arasında sayı olmalı$/, ([, min, max]) => `${numbers.format(Number(min))} ile ${numbers.format(Number(max))} arasında bir sayı yaz.`],
  // Yıl basamaklara ayrılmaz: "1.900" değil "1900".
  [/^(\d{4}) ile (\d{4}) arasında tam sayı olmalı/, ([, min, max], { received }) =>
    `${min} ile ${max} arasında bir yıl yaz${Number(received) > Number(max) ? "; burası 18 yaşından büyükler içindir" : ""}.`],
  [/^1 ile (\d+) arasında tam sayı olmalı/, ([, max], { received }) =>
    isBlank(received) ? "Boş bırakılamaz." : `1 ile ${numbers.format(Number(max))} arasında bir tam sayı yaz.`],
  [/^IANA saat dilimi olmalı/, () => "Listeden bir saat dilimi seç."],
  [/biçiminde saat olmalı/, () => "Geçerli bir saat seç."],
  [/^kütüphanede var olan bir yiyecek olmalı$/, () => "Bu yiyecek artık kütüphanede yok; başka bir yiyecek seç."],
  [/^kütüphanede duran bir yiyecek olmalı/, () => "Bu yiyecek kütüphaneden çıkarılmış; başka bir yiyecek seç."],
  [/^kütüphaneden çıkarılmış bir yiyecek olmalı$/, () => "Bu yiyecek zaten kütüphanede; geri getirilecek bir şey yok."],
  [/^var olan bir yiyecek olmalı$/, () => "Bu yiyecek artık kütüphanede yok; başka bir yiyecek seç."],
  [/^var olan bir (su kaydı|kayıt) olmalı$/, () => "Bu kayıt artık yok; sayfayı yenile."],
  [/^silinmemiş bir kayıt olmalı/, () => "Bu kayıt silinmiş; düzeltmek için önce geri getir."],
  [/^silinmemiş bir su kaydı olmalı/, () => "Bu su zaten silinmiş; sayfayı yenile."],
  [/^silinmiş bir (su kaydı|kayıt) olmalı$/, () => "Bu kayıt zaten yerinde; geri getirilecek bir şey yok."],
  [/^daha önce başka bir içerikle kullanıldı/, () => "Bu gönderim başka bir içerikle karıştı; yeniden gönder."],
  [/^için yer kalmadı: hesap başına en çok (\d+) (kayıt|yiyecek|su kaydı)/, ([, max, what]) =>
    `Hesabında yer kalmadı: en çok ${numbers.format(Number(max))} ${what} tutulabilir.`],
  [/^verilmemeli: içilen su/, () => "Su artık ayrı tutuluyor; sayfayı yenile."],
  [/^bilinmeyen besin/, () => "Bu besin tanınmıyor; sayfayı yenile."],
];

const GENERIC = "Bu değer kabul edilmedi.";

/** Kutunun altında duracak ileti: yalnızca ne beklendiği. */
export function problemText(problem: Problem): string {
  for (const [pattern, say] of RULES) {
    const match = problem.expected.match(pattern);
    if (match) return say(match, problem);
  }
  return GENERIC;
}

/** Alanın kullanıcının gördüğü adı: besinse besinin adı. Bilinmiyorsa yok. */
export function fieldName(field: string, nutrients: NutrientNames): string | undefined {
  const key = field.startsWith("nutrients.") ? field.slice("nutrients.".length) : undefined;
  return key === undefined ? FIELDS[field] : nutrients.find((nutrient) => nutrient.key === key)?.name;
}

/** Kutusu bulunamayan sorun formun başında, hangi alana ait olduğuyla: "Gün: … arasında bir gün seç." */
export function generalProblemText(problem: Problem, nutrients: NutrientNames): string {
  const name = fieldName(problem.field, nutrients);
  return name ? `${name}: ${problemText(problem)}` : problemText(problem);
}

/** Yazıldıktan sonra göz atılması gereken değer; kayıt yazılmıştır. */
export function warningText(warning: Warning, nutrients: NutrientNames): string {
  switch (warning.code) {
    case "high_energy":
      return "Tek kayıtta 3.000 kcal'den fazla; miktarı denetle.";
    case "unusual_amount": {
      const values = Object.entries((warning.received ?? {}) as Record<string, number>).map(([key, amount]) => {
        const nutrient = nutrients.find((item) => item.key === key);
        return nutrient ? `${nutrient.name} ${numbers.format(amount)} ${nutrient.unit}` : null;
      });
      const list = values.filter(Boolean).join(", ");
      return list ? `Olağan dışı miktar: ${list}. Birimi doğru mu?` : "Olağan dışı bir miktar var; birimleri denetle.";
    }
    case "future_day":
      return "Kayıt ileri bir güne yazıldı.";
    case "old_day":
      return "Kayıt altı aydan eski bir güne yazıldı.";
    case "nutrients_unchanged":
      return "Gram değişti, besin değerleri değişmedi: serbest kaydın değerleri gramdan hesaplanmaz.";
    case "duplicate_food":
      return "Kütüphanede aynı adla başka bir yiyecek var.";
  }
}
