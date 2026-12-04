/**
 * Table marketplace_live: which fields of which products are live on which
 * site (migration 20261204120000_marketplace_live.sql). Only reads and writes
 * of that table live here, so both the manual push (lib/marketplacePush.ts)
 * and the live update (lib/marketplaceLive.ts) can use it.
 */
import { supabaseServer } from "@/lib/supabaseServer";
import type { PushField, PushSite } from "@/lib/marketplacePushRules";

export type LiveRow = {
  site: PushSite;
  sku: string;
  field: PushField;
  live_since: string;
  started_by: string | null;
  last_value: string | number | null;
  last_sent_at: string | null;
  held_reason: string | null;
  held_at: string | null;
  off_at: string | null;
  off_by: string | null;
};

const TABLE = "marketplace_live";
const ALL = "*";
const key = (sku: string) => sku.trim().toUpperCase();

/** A product's live rows, on or off. `ready` is false until the migration is applied. */
export async function readLive(sku: string): Promise<{ rows: LiveRow[]; paused: boolean; ready: boolean }> {
  const { data, error } = await supabaseServer.from(TABLE).select("*").in("sku", [key(sku), ALL]);
  if (error) return { rows: [], paused: false, ready: false };
  const all = (data ?? []) as unknown as LiveRow[];
  return {
    rows: all.filter((r) => r.sku !== ALL),
    paused: all.some((r) => r.sku === ALL && !!r.off_at),
    ready: true,
  };
}

/** Every product with something live on a site: sku → fields. For the list. */
export async function readAllLive(): Promise<{ rows: Pick<LiveRow, "site" | "sku" | "field" | "held_reason">[]; paused: boolean; ready: boolean }> {
  const { data, error } = await supabaseServer.from(TABLE).select("site, sku, field, held_reason, off_at").limit(5000);
  if (error) return { rows: [], paused: false, ready: false };
  const all = (data ?? []) as unknown as (Pick<LiveRow, "site" | "sku" | "field" | "held_reason" | "off_at">)[];
  return {
    rows: all.filter((r) => r.sku !== ALL && !r.off_at),
    paused: all.some((r) => r.sku === ALL && !!r.off_at),
    ready: true,
  };
}

/** FMG just put these values on the site: the fields are live and in step. */
export async function markSent(
  site: PushSite,
  sku: string,
  sent: { field: PushField; value: string | number | null }[],
  by: string,
  /** A push someone clicked starts (or restarts) live; a live update only refreshes it. */
  manual: boolean,
): Promise<void> {
  const now = new Date().toISOString();
  for (const s of sent) {
    const fresh = { last_value: s.value, last_sent_at: now, held_reason: null, held_at: null };
    if (manual) {
      // Keep the first live_since if the field is already live.
      const { data } = await supabaseServer.from(TABLE).select("off_at").eq("site", site).eq("sku", key(sku)).eq("field", s.field).maybeSingle();
      const row = data as { off_at: string | null } | null;
      if (row && !row.off_at) await supabaseServer.from(TABLE).update(fresh).eq("site", site).eq("sku", key(sku)).eq("field", s.field);
      else {
        await supabaseServer
          .from(TABLE)
          .upsert({ site, sku: key(sku), field: s.field, live_since: now, started_by: by, off_at: null, off_by: null, ...fresh });
      }
    } else {
      await supabaseServer.from(TABLE).update(fresh).eq("site", site).eq("sku", key(sku)).eq("field", s.field);
    }
  }
}

/** These fields are in step with FMG without anything being sent. */
export async function markSettled(site: PushSite, sku: string, fields: PushField[]): Promise<void> {
  if (!fields.length) return;
  await supabaseServer.from(TABLE).update({ held_reason: null, held_at: null }).eq("site", site).eq("sku", key(sku)).in("field", fields).not("held_reason", "is", null);
}

export async function markHeld(site: PushSite, sku: string, holds: { field: PushField; reason: string }[]): Promise<void> {
  const now = new Date().toISOString();
  for (const h of holds) {
    await supabaseServer.from(TABLE).update({ held_reason: h.reason.slice(0, 500), held_at: now }).eq("site", site).eq("sku", key(sku)).eq("field", h.field);
  }
}

/** Stop sending these fields on their own. `fields` empty = every field of the product on that site. */
export async function turnOff(site: PushSite, sku: string, fields: PushField[], by: string): Promise<void> {
  let q = supabaseServer.from(TABLE).update({ off_at: new Date().toISOString(), off_by: by, held_reason: null, held_at: null }).eq("site", site).eq("sku", key(sku)).is("off_at", null);
  if (fields.length) q = q.in("field", fields);
  await q;
}

/** Pause or resume every live update at once. */
export async function setPaused(paused: boolean, by: string): Promise<void> {
  const { error } = await supabaseServer
    .from(TABLE)
    .upsert({ site: ALL, sku: ALL, field: ALL, off_at: paused ? new Date().toISOString() : null, off_by: paused ? by : null });
  if (error) throw new Error("Live updates aren't set up yet. (Migration 20261204120000_marketplace_live.sql needs to be applied.)");
}
