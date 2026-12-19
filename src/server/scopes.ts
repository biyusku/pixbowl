/** Araçların isteyebileceği kapsamlar. */
export const NUTRITION_SCOPES = ["nutrition:read", "nutrition:write"] as const;

export type NutritionScope = (typeof NUTRITION_SCOPES)[number];

/** `offline_access` bir izin değil, yenileme belirteci isteğidir; hiçbir araç onu istemez. */
export const OAUTH_SCOPES = [...NUTRITION_SCOPES, "offline_access"] as const;
