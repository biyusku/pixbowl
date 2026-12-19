import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { Db } from "../db/client.ts";
import { createEntries, createEntriesInput } from "../services/entries.ts";
import { listNutrients } from "../services/nutrients.ts";
import { entryLine, toEntryLine, toWriteResult, writeResult } from "./shape.ts";
import { addTool } from "./tool.ts";

export function registerEntryTools(server: McpServer, db: Db) {
  const units = listNutrients(db).map(({ key, unit }) => `${key} ${unit}`);

  addTool(server, "log_entries", {
    scope: "nutrition:write",
    destructive: false,
    title: "Kayıt ekle",
    description: `Yenen ve içilenleri kaydeder. Tek çağrıda 1-100 kayıt; biri geçersizse hiçbiri yazılmaz.

Önce search_foods ile yiyecek kütüphanesine bakılır. Her kayıt iki biçimden biridir:
- Kütüphaneden: food_id ve grams. Adı ve besinleri sunucu yazar; name ve nutrients verilmez.
- Serbest: name ve nutrients. Buradaki nutrients kaydın TOPLAMIDIR, 100 gramın değeri değildir: 100 gramı 200 kcal olan yiyecekten 150 g yendiyse energy 300 yazılır.

Bilinmeyen besin hiç yazılmaz. 0 "bu yiyecekte yok" demektir, "bilmiyorum" yerine yazılmaz.
Besinler ve birimleri: ${units.join(", ")}.

Kabuğu, çekirdeği ya da kemiğiyle tartılan kütüphane yiyeceğinde grams_basis with_shell verilir; sunucu gramı yiyeceğin edible_ratio değeriyle çarpar. Kabuksuz tartıldıysa eaten.

Yanıt: kayıtların kimlikleri ve etkilenen her günün kısa özeti. Kısa özette makrolar ve aşılan üst sınırlar vardır, kalan besinler get_summary ile alınır. total null ise o besinin verisi hiçbir kayıtta yoktur; entries_with_data entry_count'tan küçükse toplam eksiktir. target yoksa hedef konmamıştır.
warnings hata değildir, kayıt yazılmıştır: kullanıcıya iletilir, değer yanlışsa update_entry ile düzeltilir.`,
    input: createEntriesInput.shape,
    output: z.object({ entries: z.array(entryLine), ...writeResult }),
    run: (input, context) => {
      const result = createEntries(db, context, input);
      return { entries: result.entries.map(toEntryLine), ...toWriteResult(result) };
    },
  });
}
