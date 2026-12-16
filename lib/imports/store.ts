import { supabaseServer } from "@/lib/supabaseServer";
import type { UserRole } from "@/components/UserContext";
import { adapterFor, type ImportAdapter } from "./adapters";
import { countRows, describeCounts, sameValue, type Counts, type ImportKind, type ImportRow } from "./engine";

/**
 * Saved imports (table import_batches, migration 20261204050000): the
 * proposal Sage made, then what Apply really changed, so Undo can put it back.
 */

export type ImportBatch = {
  id: string;
  created_at: string;
  created_by: string | null;
  kind: ImportKind;
  file_name: string;
  from_image: boolean;
  status: "proposed" | "applied" | "undone";
  mapping: Record<string, string>;
  counts: Counts;
  rows: ImportRow[];
  applied_at: string | null;
  undone_at: string | null;
  result: string | null;
};

/** What the chat card shows. Small on purpose: it rides in the chat transcript. */
export type ImportCard = {
  id: string;
  kind: ImportKind;
  noun: string;
  file: string;
  counts: Counts;
  /** Labels of the fields that will change, e.g. ["Street address", "Zip"]. */
  fields: string[];
  fromImage: boolean;
  status: ImportBatch["status"];
  result?: string | null;
  /** A full copy of the records, taken before the import changed them, can be downloaded. */
  backup?: boolean;
  /** Set by the widget when the user cancels the card. */
  cancelled?: boolean;
};

const COLS = "id, created_at, created_by, kind, file_name, from_image, status, mapping, counts, rows, applied_at, undone_at, result";

/** The table isn't there until the migration is pushed. */
export const NOT_READY = "Imports aren't switched on yet. Blake needs to run the database update (db push) first.";
const missingTable = (message: string | undefined) => /import_batches|schema cache|does not exist/i.test(message ?? "");

export function cardFor(batch: ImportBatch, adapter: ImportAdapter): ImportCard {
  const touched = new Set<string>();
  for (const r of batch.rows) {
    if (r.status === "change") Object.keys(r.changes).forEach((k) => touched.add(k));
    if (r.status === "create") Object.keys(r.values ?? {}).forEach((k) => touched.add(k));
  }
  return {
    id: batch.id,
    kind: batch.kind,
    noun: adapter.noun,
    file: batch.file_name,
    counts: batch.counts,
    fields: adapter.fields.filter((f) => touched.has(f.key)).map((f) => f.label),
    fromImage: batch.from_image,
    status: batch.status,
    result: batch.result,
    backup: batch.rows.some((r) => !!r.backup),
  };
}

export async function saveProposal(input: {
  userId: string;
  kind: ImportKind;
  fileName: string;
  fromImage: boolean;
  mapping: Record<string, string>;
  rows: ImportRow[];
}): Promise<ImportBatch> {
  const { data, error } = await supabaseServer
    .from("import_batches")
    .insert({
      created_by: input.userId,
      kind: input.kind,
      file_name: input.fileName.slice(0, 200),
      from_image: input.fromImage,
      mapping: input.mapping,
      counts: countRows(input.rows),
      rows: input.rows,
    })
    .select(COLS)
    .single();
  if (error || !data) throw new Error(missingTable(error?.message) ? NOT_READY : (error?.message ?? "The import could not be saved."));
  return data as unknown as ImportBatch;
}

export async function getBatch(id: string): Promise<ImportBatch | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await supabaseServer.from("import_batches").select(COLS).eq("id", id).maybeSingle();
  if (error) throw new Error(missingTable(error.message) ? NOT_READY : error.message);
  return (data as unknown as ImportBatch) ?? null;
}

/** The person's own most recent imports (owners and admins see everyone's). */
export async function recentBatches(userId: string, role: UserRole, limit = 5): Promise<ImportBatch[]> {
  let q = supabaseServer.from("import_batches").select(COLS).order("created_at", { ascending: false }).limit(limit);
  if (role !== "owner" && role !== "admin") q = q.eq("created_by", userId);
  const { data, error } = await q;
  if (error) throw new Error(missingTable(error.message) ? NOT_READY : error.message);
  return (data ?? []) as unknown as ImportBatch[];
}

/** May this person act on this import? Their own, or any for owners and admins; and the type's own rule. */
export function mayAct(batch: ImportBatch, user: { id: string; access: string | null }): string | null {
  const adapter = adapterFor(batch.kind);
  if (!adapter) return "That kind of import isn't supported.";
  if (!adapter.canUse(user.access as UserRole)) return adapter.denied;
  if (batch.created_by !== user.id && user.access !== "owner" && user.access !== "admin") return "Only the person who started this import, or an owner or admin, can do that.";
  return null;
}

/**
 * Make the changes. First a full copy of every record about to change (all
 * its columns, not just the ones in the file) is saved on the import; if that
 * copy can't be saved, nothing is changed. Then each record is read again, so
 * the "before" kept for undo is what was really there at this moment. One
 * line failing doesn't stop the rest; the result says how many went through.
 */
export async function applyBatch(batch: ImportBatch, userId: string): Promise<ImportBatch> {
  const adapter = adapterFor(batch.kind)!;
  if (batch.status !== "proposed") throw new Error(batch.status === "applied" ? "This import was already applied." : "This import was undone. Send the file again to redo it.");
  const existing = new Map((await adapter.load()).map((r) => [r.id, r]));
  let updated = 0;
  let added = 0;
  const failed: string[] = [];
  const rows = [...batch.rows];

  // The safety copy, before any write. A copy from an earlier try that was
  // cut short is kept: it is the older, truer "before".
  const need = [...new Set(rows.filter((r) => r.status === "change" && r.id && !r.backup && existing.has(r.id)).map((r) => r.id!))];
  if (need.length) {
    let copies: Awaited<ReturnType<typeof adapter.backup>>;
    try {
      copies = await adapter.backup(need);
    } catch (e) {
      throw new Error(`The backup copy couldn't be made, so nothing was changed. Please try again. (${e instanceof Error ? e.message : "read failed"})`);
    }
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const copy = r.status === "change" && r.id && !r.backup ? copies.get(r.id) : undefined;
      if (copy) rows[i] = { ...r, backup: copy };
    }
    const saved = await supabaseServer.from("import_batches").update({ rows }).eq("id", batch.id).eq("status", "proposed").select("id").maybeSingle();
    if (saved.error) throw new Error(`The backup copy couldn't be saved, so nothing was changed. Please try again. (${saved.error.message})`);
    if (!saved.data) throw new Error("This import was already applied.");
  }

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    try {
      if (r.status === "change" && r.id) {
        const rec = existing.get(r.id);
        if (!rec) throw new Error("it no longer exists");
        if (!r.backup) throw new Error("no backup copy could be made, so it was left alone");
        const patch = Object.fromEntries(Object.entries(r.changes).map(([k, c]) => [k, c.to]));
        const before = Object.fromEntries(Object.keys(patch).map((k) => [k, rec.values[k] ?? ""]));
        await adapter.update(r.id, patch);
        rows[i] = { ...r, applied: { before } };
        updated++;
      } else if (r.status === "create" && adapter.create && r.values) {
        const created_id = await adapter.create(r.values);
        rows[i] = { ...r, applied: { before: {}, created_id } };
        added++;
      }
    } catch (e) {
      failed.push(`${r.label} (${e instanceof Error ? e.message : "failed"})`);
      rows[i] = { ...r, notes: [...r.notes, "This line did not save."] };
    }
  }
  const parts = [`${updated} updated`];
  if (added) parts.push(`${added} added`);
  if (failed.length) parts.push(`${failed.length} did not save: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}`);
  const { data, error } = await supabaseServer
    .from("import_batches")
    .update({ status: "applied", rows, applied_at: new Date().toISOString(), applied_by: userId, result: parts.join(", ") })
    .eq("id", batch.id)
    .eq("status", "proposed")
    .select(COLS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("This import was already applied.");
  return data as unknown as ImportBatch;
}

/**
 * Put it back. A field goes back only if it still holds what the import
 * wrote: something a person changed since then is theirs and stays. Records
 * the import added are removed.
 */
export async function undoBatch(batch: ImportBatch): Promise<ImportBatch> {
  const adapter = adapterFor(batch.kind)!;
  if (batch.status !== "applied") throw new Error(batch.status === "undone" ? "This import was already undone." : "This import was never applied, so there is nothing to undo.");
  const existing = new Map((await adapter.load()).map((r) => [r.id, r]));
  const fields = new Map(adapter.fields.map((f) => [f.key, f]));
  let restored = 0;
  let removed = 0;
  let kept = 0;
  const stayed: string[] = [];
  for (const r of batch.rows) {
    if (!r.applied) continue;
    try {
      if (r.applied.created_id) {
        if (adapter.remove && existing.has(r.applied.created_id)) {
          try {
            await adapter.remove(r.applied.created_id);
            removed++;
          } catch (e) {
            stayed.push(`${r.label} (${e instanceof Error ? e.message : "couldn't be removed"})`);
          }
        }
      } else if (r.id) {
        const rec = existing.get(r.id);
        if (!rec) continue;
        const patch: Record<string, string> = {};
        for (const [k, c] of Object.entries(r.changes)) {
          const f = fields.get(k);
          if (f && sameValue(rec.values[k] ?? "", c.to, f)) patch[k] = r.applied.before[k] ?? "";
          else kept++;
        }
        if (Object.keys(patch).length) {
          await adapter.update(r.id, patch);
          restored++;
        }
      }
    } catch {
      kept++;
    }
  }
  const parts = [`${restored} put back`];
  if (removed) parts.push(`${removed} added ${adapter.noun}${removed === 1 ? "" : "s"} removed`);
  if (kept) parts.push(`${kept} value${kept === 1 ? "" : "s"} left alone because someone changed ${kept === 1 ? "it" : "them"} after the import`);
  if (stayed.length) parts.push(`${stayed.length} added ${adapter.noun}${stayed.length === 1 ? "" : "s"} left in place: ${stayed.slice(0, 5).join("; ")}${stayed.length > 5 ? "…" : ""}`);
  const { data, error } = await supabaseServer
    .from("import_batches")
    .update({ status: "undone", undone_at: new Date().toISOString(), result: `Undone: ${parts.join(", ")}` })
    .eq("id", batch.id)
    .select(COLS)
    .single();
  if (error || !data) throw new Error(error?.message ?? "The undo could not be recorded.");
  return data as unknown as ImportBatch;
}

/**
 * Put every record this import changed back exactly as the backup has it,
 * even where someone has edited it since (that is the difference from Undo).
 * Only the fields an import of this kind can write are restored; the rest of
 * the record was never touched by the import. What is there now is saved
 * first, and records the import added are removed.
 */
export async function restoreBatch(batch: ImportBatch): Promise<ImportBatch> {
  const adapter = adapterFor(batch.kind)!;
  if (batch.status === "proposed") throw new Error("This import was never applied, so there is nothing to restore.");
  const rows = [...batch.rows];
  const added = batch.status === "applied" ? rows.map((r) => r.applied?.created_id).filter((id): id is string => !!id) : [];
  const backed = [...new Set(rows.filter((r) => r.id && r.backup).map((r) => r.id!))];
  if (!backed.length && !added.length) throw new Error("This import has no backup copy to restore from.");

  let now: Awaited<ReturnType<typeof adapter.backup>>;
  try {
    now = await adapter.backup([...backed, ...added]);
  } catch (e) {
    throw new Error(`The records couldn't be read, so nothing was changed. Please try again. (${e instanceof Error ? e.message : "read failed"})`);
  }
  // Keep what is about to be overwritten (the first time only: a second
  // restore would otherwise replace it with already-restored values).
  let keep = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const cur = r.id && r.backup && !r.replaced ? now.get(r.id) : undefined;
    if (cur) {
      rows[i] = { ...r, replaced: cur };
      keep = true;
    }
  }
  if (keep) {
    const saved = await supabaseServer.from("import_batches").update({ rows }).eq("id", batch.id).select("id").maybeSingle();
    if (saved.error || !saved.data) throw new Error(`A copy of the current records couldn't be saved, so nothing was changed. Please try again.${saved.error ? ` (${saved.error.message})` : ""}`);
  }

  const writable = adapter.fields.filter((f) => !f.matchOnly).map((f) => f.key);
  let restored = 0;
  let already = 0;
  let gone = 0;
  let removed = 0;
  const failed: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    try {
      if (r.id && r.backup && !seen.has(r.id)) {
        seen.add(r.id);
        const cur = now.get(r.id);
        if (!cur) {
          gone++;
          continue;
        }
        const want = adapter.valuesOf(r.backup);
        const have = adapter.valuesOf(cur);
        const patch = Object.fromEntries(writable.filter((k) => k in want && want[k] !== (have[k] ?? "")).map((k) => [k, want[k]]));
        if (Object.keys(patch).length) {
          await adapter.update(r.id, patch);
          restored++;
        } else already++;
      } else if (r.applied?.created_id && added.includes(r.applied.created_id) && adapter.remove && now.has(r.applied.created_id)) {
        await adapter.remove(r.applied.created_id);
        removed++;
      }
    } catch (e) {
      failed.push(`${r.label} (${e instanceof Error ? e.message : "failed"})`);
    }
  }
  const s = (n: number) => `${n} ${adapter.noun}${n === 1 ? "" : "s"}`;
  const parts = [`${s(restored)} put back as ${restored === 1 ? "it was" : "they were"} before the import`];
  if (already) parts.push(`${already} already matched the backup`);
  if (removed) parts.push(`${removed} added by the import removed`);
  if (gone) parts.push(`${gone} no longer exist`);
  if (failed.length) parts.push(`${failed.length} did not restore: ${failed.slice(0, 5).join("; ")}${failed.length > 5 ? "…" : ""}`);
  const { data, error } = await supabaseServer
    .from("import_batches")
    .update({ status: "undone", undone_at: new Date().toISOString(), result: `Restored from backup: ${parts.join(", ")}` })
    .eq("id", batch.id)
    .select(COLS)
    .single();
  if (error || !data) throw new Error(error?.message ?? "The restore could not be recorded.");
  return data as unknown as ImportBatch;
}

export { describeCounts };
