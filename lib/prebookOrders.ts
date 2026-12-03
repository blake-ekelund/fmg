import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import { loadCustomerIndex, matchCustomer } from "@/lib/customerMatch";
import {
  prebookOrderItems,
  prebookRef,
  type PrebookRequest,
} from "@/lib/storefrontPrebooking";

/**
 * Holiday prebooks → the `orders` table, so they ride the SAME pipeline as
 * Faire and MarketTime orders: a row (and invoice) on the Orders page, the
 * estimate sweep pushing them into Fishbowl under the buyer's real customer,
 * and tracking-sync picking up the shipment.
 *
 * Shape decisions (mirroring app/api/cron/faire-order-sync):
 *  - source='prebook', external_ref = the first 8 characters of the prebook's
 *    id, upper-cased. The unique (source, external_ref) index makes re-runs
 *    idempotent; the Customer PO becomes `<ref>-PREBOOK` (orderRef).
 *  - store='prebook' — deliberately NOT the storefront the buyer used. A
 *    'sassy'/'ni' store would put prebooks into storefront analytics and the
 *    storefront's shipped/delivered emails; the brand is in the note instead.
 *  - channel='wholesale', payment_status='unpaid', payment_terms='NET 30' —
 *    nothing is charged at reservation time; the buyer is invoiced on the SO.
 *  - Quantities are Fishbowl eaches, not case packs (prebookOrderItems).
 *
 * Which prebooks come over: status 'new' or 'contacted' only. 'converted' and
 * 'archived' are the ones ops already keyed into Fishbowl by hand (SO 24511,
 * 24524, 24682 — Blake, 2026-12-02), and importing them would push a second
 * SO for the same order.
 */

const IMPORT_STATUSES = ["new", "contacted"];

export type PrebookSyncResult = {
  checked: number;
  imported: Array<Record<string, unknown>>;
  skipped: Array<Record<string, unknown>>;
  rematched: Array<Record<string, unknown>>;
  failed: Array<Record<string, unknown>>;
  note?: string;
  dry: boolean;
};

export async function syncPrebookOrders(
  admin: SupabaseClient,
  opts: { dry?: boolean } = {},
): Promise<PrebookSyncResult> {
  const dry = opts.dry === true;
  const result: PrebookSyncResult = {
    checked: 0,
    imported: [],
    skipped: [],
    rematched: [],
    failed: [],
    dry,
  };

  const { data: prebooks, error } = await supabaseServer
    .from("holiday_prebook_requests")
    .select("*")
    .in("status", IMPORT_STATUSES)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) {
    if (/schema cache|does not exist|relation/i.test(error.message)) {
      return { ...result, note: "holiday_prebook_requests isn't there yet." };
    }
    throw new Error(error.message);
  }
  const rows = (prebooks ?? []) as PrebookRequest[];
  result.checked = rows.length;

  // Which are already in? One query on the dedupe key. A prebook whose order
  // was archived or cancelled stays that way — it was seen, so it's skipped.
  const refs = rows.map((r) => prebookRef(r.id));
  const seen = new Set<string>();
  if (refs.length > 0) {
    const { data: existing, error: exErr } = await admin
      .from("orders")
      .select("external_ref")
      .eq("source", "prebook")
      .in("external_ref", refs);
    if (exErr) throw new Error(exErr.message);
    for (const e of existing ?? []) seen.add(e.external_ref as string);
  }

  const fresh = rows.filter((r) => !seen.has(prebookRef(r.id)));
  const customerIndex = fresh.length > 0 || !dry ? await loadCustomerIndex() : null;

  for (const r of fresh) {
    const ref = prebookRef(r.id);
    const items = prebookOrderItems(r);
    if (items.length === 0) {
      result.skipped.push({ ref: `${ref}-PREBOOK`, reason: "Nothing reserved." });
      continue;
    }
    const subtotal = Math.round(items.reduce((s, it) => s + it.total, 0) * 100) / 100;
    const match = customerIndex
      ? matchCustomer(customerIndex, { business_name: r.business_name, email: r.email })
      : null;
    const brand = r.store === "ni" ? "Natural Inspirations" : "Sassy";

    const row: Record<string, unknown> = {
      source: "prebook",
      external_ref: ref,
      store: "prebook",
      channel: "wholesale",
      status: "new",
      payment_status: "unpaid",
      payment_terms: "NET 30",
      // Keep the date the buyer reserved — it's the order date on the SO.
      created_at: r.created_at,
      business_name: r.business_name,
      contact_name: r.contact_name,
      email: r.email,
      phone: r.phone,
      ship_to: null,
      bill_to: null,
      items,
      subtotal,
      shipping: 0,
      tax: 0,
      discount: 0,
      total: subtotal,
      note: [`${brand} holiday prebook ${r.id}`, r.notes?.trim()].filter(Boolean).join(" — "),
      fishbowl_customer: match?.name ?? null,
      fishbowl_customer_id: match?.customerId ?? null,
    };

    const report = {
      ref: `${ref}-PREBOOK`,
      buyer: r.business_name,
      lines: items.length,
      subtotal,
      customer: match ? `${match.name} (${match.via})` : "NO MATCH",
    };
    if (dry) {
      result.imported.push({ ...report, dry: true });
      continue;
    }
    const { error: insErr } = await admin.from("orders").insert(row);
    if (insErr) {
      result.failed.push({ ref: `${ref}-PREBOOK`, error: insErr.message });
      continue;
    }
    result.imported.push(report);
  }

  // Self-heal: a prebook from a buyer who wasn't in Fishbowl yet gets matched
  // once ops creates the customer.
  if (!dry && customerIndex) {
    const { data: unmatched } = await admin
      .from("orders")
      .select("id, external_ref, business_name, email")
      .eq("source", "prebook")
      .is("fishbowl_customer", null)
      .is("fishbowl_entered_at", null);
    for (const o of unmatched ?? []) {
      const match = matchCustomer(customerIndex, {
        business_name: o.business_name as string | null,
        email: o.email as string | null,
      });
      if (!match) continue;
      const { error: upErr } = await admin
        .from("orders")
        .update({ fishbowl_customer: match.name, fishbowl_customer_id: match.customerId })
        .eq("id", o.id);
      if (!upErr) {
        result.rematched.push({ ref: `${o.external_ref}-PREBOOK`, customer: `${match.name} (${match.via})` });
      }
    }
  }

  return result;
}
