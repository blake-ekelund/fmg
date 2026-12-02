// Server-only: carries out archive / cancel on one order or many.
import type { SupabaseClient } from "@supabase/supabase-js";
import { actionPatch, actionProblem, type OrderAction } from "@/lib/orderActions";

export const ORDER_ACTIONS_HINT =
  "Archive and cancel need a database update first: run npx supabase db push from the fmg folder (20261202020000_orders_cancel_archive.sql), then try again.";

/**
 * One action on each of `ids`. Orders it can't apply to are skipped with the
 * reason; the rest are written. Returns the saved rows, or what to tell the
 * person when nothing could be saved.
 */
export async function applyOrderAction(
  admin: SupabaseClient,
  ids: string[],
  action: OrderAction,
  who: string,
  reason?: string | null,
): Promise<{ saved: Record<string, unknown>[]; skipped: { id: string; why: string }[] } | { error: string; status: number }> {
  const { data, error } = await admin
    .from("orders")
    .select("id, status, source, channel, payment_status, fishbowl_entered_at, fishbowl_estimate_num, tracking_code")
    .in("id", ids);
  if (error) return { error: error.message, status: 500 };
  const rows = (data ?? []) as Record<string, unknown>[];
  if (!rows.length) return { error: "Those orders no longer exist. Refresh the page.", status: 404 };

  const saved: Record<string, unknown>[] = [];
  const skipped: { id: string; why: string }[] = [];
  const now = new Date().toISOString();
  for (const row of rows) {
    const why = actionProblem(action, row);
    if (why) {
      skipped.push({ id: String(row.id), why });
      continue;
    }
    const { data: after, error: e } = await admin
      .from("orders")
      .update(actionPatch(action, row, who, reason, now))
      .eq("id", row.id as string)
      .select("*")
      .maybeSingle();
    if (e) {
      if (/archived_by|cancelled_|cancel_reason|schema cache/i.test(e.message)) {
        return { error: ORDER_ACTIONS_HINT, status: 503 };
      }
      return { error: e.message, status: 500 };
    }
    if (after) saved.push(after as Record<string, unknown>);
  }
  return { saved, skipped };
}
