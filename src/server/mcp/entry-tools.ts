import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";
import type { UserDb } from "../db/user.ts";
import {
  createEntries,
  createEntriesInput,
  deleteEntry,
  entryIdInput,
  listEntries,
  listEntriesInput,
  restoreEntry,
  updateEntries,
  updateEntriesInput,
} from "../services/entries.ts";
import { listNutrients } from "../services/nutrients.ts";
import { withoutWater } from "../services/water-nutrient.ts";
import {
  editResult,
  entryFields,
  entryLine,
  fitPage,
  macroValues,
  pageInfo,
  suggestionResult,
  toEditResult,
  toEntryFields,
  toEntryLine,
  toMacros,
  toSuggestionResult,
  toWriteResult,
  writeResult,
} from "./shape.ts";
import { addTool } from "./tool.ts";

export async function registerEntryTools(server: McpServer, user: UserDb) {
  const units = withoutWater(await listNutrients(user.db)).map(({ key, unit }) => `${key} ${unit}`);

  addTool(server, "log_entries", {
    scope: "nutrition:write",
    destructive: false,
    title: "Kayıt ekle",
    description: `Yenen ve içilenleri kaydeder; içme suyu log_water'a yazılır. Tek çağrıda 1-100 kayıt; biri geçersizse hiçbiri yazılmaz. Önce search_foods ile kütüphaneye bakılır. Her kayıt iki biçimden biridir:
- Kütüphaneden: food_id ve grams ya da portions ("iki paket" için portions 2). Adı ve besinleri sunucu yazar.
- Serbest: name ve nutrients. Buradaki nutrients kaydın TOPLAMIDIR, 100 gramın değeri değildir: 100 gramı 200 kcal olan yiyecekten 150 g yendiyse energy 300 yazılır.

Bilinmeyen besin hiç yazılmaz. 0 "bu yiyecekte yok" demektir, "bilmiyorum" yerine yazılmaz. Olmadığı bilinen değer ise 0 yazılır: sade kahvede protein ve yağ, mineral tabletinde kalori ve makrolar. Yazılmazsa günün toplamı "eksik veri" görünür.
Besinler ve birimleri: ${units.join(", ")}.

Yanıt: etkilenen günlerin kısa özeti (en çok son üç gün), makrolar ve aşılan üst sınırlar; kalan besinler get_summary'dedir. total null ise o besinin verisi hiçbir kayıtta yoktur. remaining hedef eksi total'dir, hedef aşıldıysa eksi. entries_with_data entry_count'tan küçükse toplam eksiktir, gerçek kalan daha azdır. target yoksa hedef konmamıştır.
save_to_library: son 30 günün en az 3 ayrı gününde (days) yenmiş, kütüphanede olmayan serbest kayıtlar. Sormadan upsert_foods from_entries ile eklenir, kullanıcıya tek cümleyle söylenir.
warnings hata değildir, kayıt yazılmıştır: kullanıcıya iletilir, değer yanlışsa update_entries ile düzeltilir.`,
    input: createEntriesInput.shape,
    output: z.object({ entries: z.array(entryLine), ...suggestionResult, ...writeResult }),
    run: async (input, context) => {
      const result = await createEntries(user, context, input);
      return { entries: result.entries.map(toEntryLine), ...toSuggestionResult(result), ...toWriteResult(result) };
    },
  });

  addTool(server, "update_entries", {
    scope: "nutrition:write",
    destructive: true,
    title: "Kayıtları düzelt",
    description: `Kayıtları düzeltir, tek çağrıda 1-100; biri geçersizse hiçbiri yazılmaz. id (log_entries ya da list_entries'ten) ve yalnızca değişen alanlar verilir.

- Kütüphane kaydında miktar değişince besinler yeniden hesaplanır. Serbest kayıtta hesaplanmaz: gram değişiyorsa yeni toplamlar nutrients ile birlikte verilir.
- nutrients içinde yalnızca verilenler değişir; değerler yine kaydın toplamıdır, null "bilinmiyor" yapar.
- Kaydın yiyeceği değiştirilemez; kayıt silinip doğrusu yeniden girilir.

Yanıttaki günlük özet log_entries'teki gibidir.`,
    input: updateEntriesInput.shape,
    output: z.object({ ...editResult, ...writeResult }),
    run: async (input, context) => {
      const result = await updateEntries(user, context, input);
      return { ...toEditResult(await listNutrients(user.db), input.entries, result.entries), ...toWriteResult(result) };
    },
  });

  addTool(server, "delete_entry", {
    scope: "nutrition:write",
    destructive: true,
    title: "Kaydı sil",
    description: `Kaydı siler, özetlerden düşer; restore_entry aynı id ile geri getirir.`,
    input: entryIdInput.shape,
    output: z.object({ entry: entryLine, ...writeResult }),
    run: async (input, context) => {
      const result = await deleteEntry(user, context, input);
      return { entry: toEntryLine(result.entry), ...toWriteResult(result) };
    },
  });

  addTool(server, "restore_entry", {
    scope: "nutrition:write",
    destructive: false,
    title: "Silinen kaydı geri getir",
    description: `Silinmiş kaydı geri getirir. id bilinmiyorsa list_entries include_deleted: true ile bulunur.`,
    input: entryIdInput.shape,
    output: z.object({ entry: entryLine, ...writeResult }),
    run: async (input, context) => {
      const result = await restoreEntry(user, context, input);
      return { entry: toEntryLine(result.entry), ...toWriteResult(result) };
    },
  });

  addTool(server, "list_entries", {
    scope: "nutrition:read",
    title: "Kayıtları listele",
    description: `Kayıtları en yeni gün başta listeler. Kayıt kimliği bulmak ya da ne yendiğine bakmak içindir; toplamlar get_summary'dedir.

macros'ta null olan ve nutrients'ta olmayan besin bilinmiyor demektir. include_nutrients: true ile gelen nutrients özetlerden ince yuvarlanır, hesap bunlardan yapılır. Boş alanlar yazılmaz.
next_offset null değilse devamı vardır, offset olarak verilir.`,
    input: {
      ...listEntriesInput.shape,
      include_nutrients: z.boolean("true ya da false olmalı").default(false).describe("Makrolar yerine bütün besinler"),
    },
    output: z.object({
      entries: z.array(
        entryFields.extend({ macros: macroValues.optional(), nutrients: z.record(z.string(), z.number()).optional() }),
      ),
      ...pageInfo,
    }),
    run: async ({ include_nutrients, ...input }) => {
      const { entries, total } = await listEntries(user, input);
      const nutrients = await listNutrients(user.db);
      const { rows, ...page } = fitPage(
        entries.map((entry) => ({
          ...toEntryFields(entry),
          ...(include_nutrients ? { nutrients: entry.precise_nutrients } : { macros: toMacros(nutrients, entry.nutrients) }),
        })),
        { offset: input.offset, total },
      );
      return { entries: rows, ...page };
    },
  });
}
