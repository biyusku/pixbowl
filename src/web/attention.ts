import type { NutrientSummary } from "./api.ts";
import type { Status } from "./status.tsx";

/*
 * "Dikkat çekenler" listesinin kuralları; Bugün'de de Hafta'da da aynı. Durumlar ve yüzdeler sunucudan gelir,
 * burada yalnızca sıralanır ve ne söyleneceği seçilir.
 */

/** Değeri bazı kayıtlarda bilinmiyor: toplam ve ortalama, gerçeğin alt sınırıdır. */
export const isPartial = ({ total, entries_with_data }: Pick<NutrientSummary, "total" | "entries_with_data">, { entry_count }: { entry_count: number }) =>
  total !== null && entries_with_data < entry_count;

export const percentOrZero = ({ target_percent }: Pick<NutrientSummary, "target_percent">) => target_percent ?? 0;

/** Dikkat isteyen besinler: önce aşılanlar (en çok aşan başta), sonra eksikler (en düşük başta). */
export function attentionOf(nutrients: NutrientSummary[]) {
  const over = nutrients.filter(({ status }) => status === "over").sort((a, b) => percentOrZero(b) - percentOrZero(a));
  const low = nutrients.filter(({ status }) => status === "low").sort((a, b) => percentOrZero(a) - percentOrZero(b));
  return [...over, ...low];
}

/**
 * Kapalı satırın sağında gizli kalanı söyler: "1 aşılan, 5 eksik daha"; o da yoksa verisi bilinmeyen hedefli besinleri.
 * Hiçbirinin verisi yoksa bunu listedeki cümle söylüyordur, burada yinelenmez.
 */
export function restText(hidden: NutrientSummary[], targeted: NutrientSummary[]): string | null {
  const count = (status: Status) => hidden.filter((nutrient) => nutrient.status === status).length;
  const parts = [count("over") > 0 && `${count("over")} aşılan`, count("low") > 0 && `${count("low")} eksik`].filter(Boolean);
  if (parts.length > 0) return `${parts.join(", ")} daha`;
  const unknown = targeted.filter(({ total }) => total === null).length;
  return unknown > 0 && unknown < targeted.length ? `${unknown} besinin verisi yok` : null;
}

/**
 * Eksik ya da aşılan besin yokken ne söylenir. Verisi bilinmeyen besin için "eksik değil" denemez. `beyondMacros`:
 * kalori ve makrolar listede değil, sahne kartındadır; cümle onları dışarıda bıraktığını söyler.
 */
export function nothingText(targeted: NutrientSummary[], beyondMacros: boolean): string {
  const known = targeted.filter(({ total }) => total !== null).length;
  if (known === 0) return beyondMacros ? "Kalori ve makrolar dışındaki besinlerin verisi yok." : "Hedefi olan besinlerin verisi yok.";
  const text = known < targeted.length ? "verisi olan besinlerde eksik ya da aşılan yok." : "eksik ya da aşılan besin yok.";
  if (!beyondMacros) return text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);
  return `Kalori ve makrolar dışında${known < targeted.length ? "," : ""} ${text}`;
}
