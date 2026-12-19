import { and, desc, eq, lt } from "drizzle-orm";
import * as z from "zod";
import type { Reader } from "../db/client.ts";
import { AUDITED_ENTITIES, auditLog } from "../db/nutrition-schema.ts";
import { oneOf, pageLimit, parseInput, strictObject } from "./input.ts";

export const listChangesInput = strictObject({
  entity: oneOf(AUDITED_ENTITIES).optional(),
  entity_id: z.string("metin olmalı").optional(),
  limit: pageLimit,
  before_id: z.int("tam sayı olmalı").optional().describe("Önceki sayfanın next_before_id değeri"),
});

export type Change = typeof auditLog.$inferSelect;

/** Bütün yazmaların günlüğü, en yenisi başta. Devamı varsa `next_before_id` doludur. */
export function listChanges(
  db: Reader,
  input: z.input<typeof listChangesInput> = {},
): { changes: Change[]; next_before_id: number | null } {
  const { entity, entity_id, limit, before_id } = parseInput(listChangesInput, input);
  const rows = db
    .select()
    .from(auditLog)
    .where(
      and(
        entity && eq(auditLog.entity, entity),
        entity_id === undefined ? undefined : eq(auditLog.entity_id, entity_id),
        before_id === undefined ? undefined : lt(auditLog.id, before_id),
      ),
    )
    .orderBy(desc(auditLog.id))
    .limit(limit + 1)
    .all();
  const changes = rows.slice(0, limit);
  return { changes, next_before_id: rows.length > limit ? (changes.at(-1)?.id ?? null) : null };
}
