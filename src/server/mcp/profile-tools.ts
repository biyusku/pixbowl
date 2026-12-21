import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Db } from "../db/client.ts";
import { getProfile, type Profile, updateProfile, updateProfileInput } from "../services/profile.ts";
import { suggestFor } from "../services/suggestion.ts";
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
  basis: z.object({ age: z.number(), basal_energy: z.number(), maintenance_energy: z.number() }).nullable(),
});

const toProfileResult = (profile: Profile) => ({ profile, ...suggestFor(profile) });

export function registerProfileTools(server: McpServer, db: Db) {
  addTool(server, "get_profile", {
    scope: "nutrition:read",
    title: "Profil ve kalori önerisi",
    description: `Beden bilgilerini, saat ayarlarını ve bunlardan hesaplanan günlük kalori ve makro önerisini verir.

suggestion sunucunun hesabıdır (Mifflin-St Jeor, hareket ve amaç katsayısı): energy kcal, ötekiler gram. Hedef olarak yazılmış değildir; geçerli hedefler get_targets'tadır, öneri kullanıcı onaylarsa set_targets ile yazılır: kalori, karbonhidrat ve yağ type around, protein type min.
missing_fields boş değilse öneri hesaplanamamıştır (null); eksik bilgiler kullanıcıdan alınıp update_profile ile yazılır, tahmin edilmez.
basis: yaş, bazal metabolizma ve amaç uygulanmadan önceki günlük harcama (kcal).`,
    input: {},
    output: profileResult,
    run: () => toProfileResult(getProfile(db)),
  });

  addTool(server, "update_profile", {
    scope: "nutrition:write",
    destructive: true,
    title: "Profili güncelle",
    description: `Beden bilgilerini ya da saat ayarlarını değiştirir; yalnızca verilen alanlar değişir, beden bilgileri null ile silinir. Yalnızca kullanıcının söylediği bilgiler yazılır. Hedefleri değiştirmez.

activity_level: sedentary hareketsiz, light haftada 1-3 gün hareket, moderate 3-5 gün, active 6-7 gün, very_active her gün ağır çalışma. goal: lose kilo vermek, maintain korumak, gain almak.
day_start günün başladığı saattir: 04:00 ise gece 03:30'da yenen önceki güne yazılır. Bu ve time_zone değişince eski kayıtların günü değişmez.

Yanıt get_profile ile aynıdır, öneri yeni bilgilerle hesaplanır.`,
    input: updateProfileInput.shape,
    output: profileResult,
    run: (input, context) => toProfileResult(updateProfile(db, context, input)),
  });
}
