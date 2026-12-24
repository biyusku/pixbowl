import type { ProfileAnswer, Target } from "../api.ts";

type Suggestion = NonNullable<ProfileAnswer["suggestion"]>;

/** Önerilen kalori ve makroların türü (docs/parca-4c.md): proteinin altı sorundur, ötekiler yaklaşılacak değerdir. */
export const FIRST_TYPES: Record<keyof Suggestion, Target["type"]> = { energy: "around", protein: "min", carbs: "around", fat: "around" };

/** Resmî değerlerin gösterildiği her yerde yazar. */
export const FOR_HEALTHY_ADULTS = "Sağlıklı yetişkinler için resmî günlük değerlerdir; hamilelik ve emzirme için değildir.";

/** "Kilo vermek" seçildiği halde öneri verdirmiyorsa. */
export const KEEPS_WEIGHT = "Boyuna göre kilon düşük olduğu için öneri kilonu korumaya göre hesaplandı.";
