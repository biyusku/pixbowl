import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import { getProfile, updateProfile, updateProfileInput } from "../services/profile.ts";
import { ACTIVITY_MEANING, GOAL_MEANING } from "../services/profile-options.ts";
import { withSuggestion } from "../services/suggestion.ts";
import { addTool } from "./tool.ts";

const profileResult = z.object({
  profile: z.object({
    birth_year: z.number().nullable(),
    sex: z.string().nullable(),
    height_cm: z.number().nullable(),
    weight_kg: z.number().nullable(),
    activity_level: z.string().nullable(),
    goal: z.string().nullable(),
    time_zone: z.string(),
    day_start: z.string(),
  }),
  missing_fields: z.array(z.string()),
  suggestion: z.object({ energy: z.number(), protein: z.number(), carbs: z.number(), fat: z.number() }).nullable(),
  reference_values: z.array(z.object({ nutrient_key: z.string(), amount: z.number(), type: z.string() })).nullable(),
  basis: z.object({ age: z.number(), basal_energy: z.number(), maintenance_energy: z.number(), goal: z.string() }).nullable(),
});

export function registerProfileTools(server: McpServer, user: UserDb) {
  addTool(server, "get_profile", {
    scope: "nutrition:read",
    title: "Profil ve kalori önerisi",
    description: `Beden bilgilerini, saat ayarlarını, bunlardan hesaplanan günlük kalori ve makro önerisini ve öteki besinlerin yaşa ve cinsiyete göre resmî değerlerini verir.

suggestion sunucunun hesabıdır (Mifflin-St Jeor, hareket ve amaç katsayısı): energy kcal, ötekiler gram. Hedef olarak yazılmış değildir; geçerli hedefler get_targets'tadır, öneri kullanıcı onaylarsa set_targets ile yazılır: kalori, karbonhidrat ve yağ type around, protein type min.
reference_values: sağlıklı yetişkinin resmî günlük değerleri, set_targets'ın istediği biçimde; hamilelik ve emzirme için değildir. Bunlar da yazılmış hedef değildir. Kullanıcının get_targets'taki hedefi farklıysa onu kendisi koymuş olabilir, sormadan değiştirilmez.
missing_fields boş değilse ikisi de hesaplanamamıştır (null); eksik bilgiler kullanıcıdan alınıp update_profile ile yazılır, tahmin edilmez.
basis: yaş, bazal metabolizma, amaç uygulanmadan önceki günlük harcama (kcal) ve hesapta kullanılan amaç. Profilde lose, burada maintain ise kişinin kilosu boyuna göre düşüktür ve öneri kilo verdirmez.`,
    input: {},
    output: profileResult,
    run: async () => withSuggestion(await getProfile(user)),
  });

  addTool(server, "update_profile", {
    scope: "nutrition:write",
    destructive: true,
    title: "Profili güncelle",
    description: `Beden bilgilerini ya da saat ayarlarını değiştirir; yalnızca verilen alanlar değişir, beden bilgileri null ile silinir. Yalnızca kullanıcının söylediği bilgiler yazılır. Hedefleri değiştirmez.

activity_level: ${ACTIVITY_MEANING}. goal: ${GOAL_MEANING}.
day_start günün başladığı saattir: 04:00 ise gece 03:30'da yenen önceki güne yazılır. Bu ve time_zone değişince eski kayıtların günü değişmez.

Yanıt get_profile ile aynıdır, öneri yeni bilgilerle hesaplanır.`,
    input: updateProfileInput.shape,
    output: profileResult,
    run: async (input, context) => withSuggestion(await updateProfile(user, context, input)),
  });
}
