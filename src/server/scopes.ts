/** Araçların isteyebileceği kapsamlar. */
export const NUTRITION_SCOPES = ["nutrition:read", "nutrition:write"] as const;

export type NutritionScope = (typeof NUTRITION_SCOPES)[number];

/** `offline_access` bir izin değil, yenileme belirteci isteğidir; hiçbir araç onu istemez. */
export const OAUTH_SCOPES = [...NUTRITION_SCOPES, "offline_access"] as const;

/**
 * İzin ekranında yazan karşılıkları. Üç veri türü aydınlatma metnindeki adlarıyladır (legal/notice.ts): yiyecek listesi
 * günlüğün, saat ayarları beden bilgilerinin içindedir. Hangi aracın hangisine dokunduğu `tests/tools/access.test.ts`'te durur.
 */
export const SCOPE_TEXTS: Record<(typeof OAUTH_SCOPES)[number], string> = {
  "nutrition:read": "Günlüğünü, hedeflerini ve beden bilgilerini okuma",
  "nutrition:write": "Bunlara ekleme yapma, değiştirme ve silme",
  offline_access: "Sen siteyi açmasan da bağlı kalma",
};
