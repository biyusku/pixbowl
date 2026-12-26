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
    description: `Beden bilgilerini, saat ayarlarını, bunlardan hesaplanan günlük kalori ve makro önerisini (suggestion) ve öteki besinlerin yaşa ve cinsiyete göre resmî değerlerini (reference_values) verir.

İkisi de yazılmış hedef değildir, geçerli hedefler get_targets'tadır; kullanıcı onaylarsa set_targets ile yazılır.
suggestion sunucunun hesabıdır (Mifflin-St Jeor): energy kcal, ötekiler gram; kalori, karbonhidrat ve yağ type around, protein type min.
reference_values sağlıklı yetişkin içindir, hamilelik ve emzirme için değildir. Kullanıcının hedefi farklıysa onu kendisi koymuş olabilir, sormadan değiştirilmez.
missing_fields boş değilse ikisi de null'dur; eksik bilgiler kullanıcıdan alınıp update_profile ile yazılır, tahmin edilmez.
basis: hesaptaki yaş, bazal metabolizma, amaç uygulanmadan önceki günlük harcama (kcal) ve amaç. Profilde lose, burada maintain ise kişinin kilosu boyuna göre düşüktür ve öneri kilo verdirmez.`,
    input: {},
    output: profileResult,
    run: async () => withSuggestion(await getProfile(user)),
  });

  addTool(server, "update_profile", {
    scope: "nutrition:write",
    destructive: true,
    title: "Profili güncelle",
    description: `Beden bilgilerini ya da saat ayarlarını değiştirir, hedefleri değiştirmez. Yalnızca verilen alanlar değişir, beden bilgileri null ile silinir. Yalnızca kullanıcının söylediği bilgiler yazılır.

activity_level: ${ACTIVITY_MEANING}. goal: ${GOAL_MEANING}.
day_start 04:00 ise gece 03:30'da yenen önceki güne yazılır. Bu ve time_zone değişince eski kayıtların günü değişmez.`,
    input: updateProfileInput.shape,
    output: profileResult,
    run: async (input, context) => withSuggestion(await updateProfile(user, context, input)),
  });
}
