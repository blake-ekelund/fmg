import { supabaseServer } from "@/lib/supabaseServer";
import type { RecordBackup } from "./engine";

/* Reading whole rows for the import types. */

export const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Whole rows (every column) of one table, added to `into` under each record's id. */
async function backupRows(into: Map<string, RecordBackup>, table: string, key: string, ids: string[]): Promise<void> {
  // In chunks: a long list of ids in one request overruns the URL length.
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabaseServer.from(table).select("*").in(key, ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const id = text(row[key]);
      into.set(id, { ...(into.get(id) ?? {}), [table]: row });
    }
  }
}

export async function backupOf(ids: string[], tables: [table: string, key: string][]): Promise<Map<string, RecordBackup>> {
  const out = new Map<string, RecordBackup>();
  for (const [table, key] of tables) await backupRows(out, table, key, ids);
  return out;
}

export async function pageAll(table: string, cols: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  // A stable order is required: paging without one silently drops rows.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseServer.from(table).select(cols).order("part").range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
