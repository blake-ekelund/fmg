import { type SupabaseClient } from "@supabase/supabase-js";
import { createEstimate, runDataQuery } from "@/lib/fishbowl";
import { estimateRowsForOrder } from "@/lib/fishbowlEstimate";
import {
  getSynapseInventoryRows,
  rollUpSynapseInventory,
  synapseConfigured,
  type SynapseItemStock,
} from "@/lib/pointb";
import { checkStock, stockHoldMessage, type StockCheck } from "@/lib/orderStockCheck";
import { upcsForParts } from "@/lib/productUpc";
import { isImportedOrder, storefrontPoRefs, type StorefrontOrder } from "@/lib/storefrontOrder";

/**
 * Push ONE storefront order into Fishbowl as an Estimate and stamp it —
 * the single code path shared by the manual button (POST
 * /api/storefront-orders/[id]/estimate) and the auto-push sweep cron.
 *
 * Server-only (Fishbowl creds + service role). Kept separate from
 * lib/fishbowlEstimate.ts so the row mapping stays pure/importable anywhere.
 */

export type PushEstimateResult = {
  soNum: string;
  soId: number;
  /** False when Fishbowl already had an SO with this number (no re-import). */
  created: boolean;
  /** The QuickBooks class the estimate booked under (the customer's own). */
  qbClass: string | null;
  /** The Point B stock check that let it through, when one ran. */
  stock?: StockCheck;
};

/** Thrown instead of pushing when Point B can't fill the order. Carries the
 *  detail so the route can render it and offer the override. */
export class StockHoldError extends Error {
  readonly check: StockCheck;
  constructor(check: StockCheck) {
    super(stockHoldMessage(check));
    this.name = "StockHoldError";
    this.check = check;
  }
}

/**
 * Synapse's whole stock list, cached for the process.
 *
 * The sweep pushes orders one at a time in a loop, and a fresh login + full
 * inventory pull per order would turn a 20-order run into 20 round trips to
 * the WMS for the same answer. Two minutes is short enough that a push is
 * never deciding on yesterday's shelf, and long enough to cover one sweep.
 */
const STOCK_TTL_MS = 2 * 60_000;
let stockCache: { at: number; taken: string; stock: Map<string, SynapseItemStock> } | null = null;

async function synapseStock(): Promise<{ stock: Map<string, SynapseItemStock>; taken: string } | null> {
  if (!synapseConfigured()) return null;
  if (stockCache && Date.now() - stockCache.at < STOCK_TTL_MS) {
    return { stock: stockCache.stock, taken: stockCache.taken };
  }
  const rows = await getSynapseInventoryRows();
  const stock = rollUpSynapseInventory(rows);
  const taken = new Date().toISOString();
  stockCache = { at: Date.now(), taken, stock };
  return { stock, taken };
}

/** Drop the cached snapshot — used by tests and by a forced re-check. */
export function clearStockCache(): void {
  stockCache = null;
}

/**
 * Throws with a human-readable message when the order can't/shouldn't be
 * pushed (cancelled, already entered, no line items, no Point B stock,
 * Fishbowl error). On success the order is stamped like the manual "Mark in
 * Fishbowl" action (fishbowl_entered_at/by) plus fishbowl_estimate_num/_at
 * when those columns exist.
 */
export async function pushOrderEstimate(
  admin: SupabaseClient,
  order: StorefrontOrder,
  customerName: string,
  enteredBy: string,
  opts: {
    /**
     * Push even though Point B is short. A person decided the order goes in
     * anyway (stock lands tomorrow, it ships short, the count is wrong) — the
     * check still runs and is still recorded, it just stops being a veto.
     */
    ignoreStock?: boolean;
    /** Order-level custom fields over the customer's territory — a new web
     *  wholesale customer's orders (WEB_ORDER_CUSTOM_FIELDS). */
    orderFields?: Record<string, string>;
  } = {},
): Promise<PushEstimateResult> {
  if (order.status === "cancelled") {
    throw new Error("Order is cancelled — not pushing it to Fishbowl.");
  }
  if (order.fishbowl_entered_at) {
    throw new Error("Order is already marked as entered into Fishbowl.");
  }
  // Marketplace policy (Blake, 2026-08-25): Faire/MarketTime orders auto-push
  // again, now that territory comes off the customer record and payment terms
  // off the order rather than both being hardcoded to house defaults. The one
  // rule that never relaxed: a marketplace order books ONLY under its matched
  // or assigned real customer, never under the pilot/storefront customer.
  // Holiday prebooks follow the same rule (lib/prebookOrders.ts).
  const isMarketplace = isImportedOrder(order);
  if (isMarketplace && !order.fishbowl_customer?.trim()) {
    throw new Error(
      "No Fishbowl customer matched/assigned for this order — assign one first.",
    );
  }
  if (order.source === "prebook") {
    const already = await existingPrebookSo(order, customerName);
    if (already) {
      throw new Error(
        `Fishbowl already has ${already} for ${customerName} with these holiday items — not pushing a second one. If that's this prebook, use Mark entered.`,
      );
    }
  }

  // UPCs ride at the end of each line's description so ops sees the barcode
  // on the SO without opening the product record.
  const upcByPart = await upcsForParts((order.items ?? []).map((it) => it.part));
  const payload = estimateRowsForOrder(order, customerName, upcByPart);

  // Point B stock gate. It runs INSIDE createEstimate (via preflight) because
  // only there are the kits expanded into the parts Point B actually holds —
  // and it runs after the dedupe read, so an order already in Fishbowl is
  // never held back over stock it no longer needs.
  let stock: StockCheck | undefined;
  const preflight = async (lines: Array<{ part: string; quantity: number }>) => {
    const snapshot = await synapseStock().catch(() => null);
    // No Point B credentials, or the WMS is down. A warehouse we cannot reach
    // is not a reason to stop entering orders — that would make Synapse a
    // single point of failure for the whole order pipeline.
    if (!snapshot) return;
    stock = checkStock(lines, snapshot.stock, { checkedAt: snapshot.taken });
    if (stock.blocking.length > 0 && !opts.ignoreStock) throw new StockHoldError(stock);
  };

  // soNum comes back from Fishbowl (auto-numbered). All formats of website
  // Customer PO identify the same order. Marketplace orders also dedupe on
  // their bare display id — ops hand-keys Faire orders with that as the PO.
  const { soId, soNum, created, qbClass } = await createEstimate(
    payload.poNum,
    customerName,
    payload.rows,
    {
      previousStorefrontRefs: storefrontPoRefs(order)?.previous,
      ...(isMarketplace && order.external_ref
        ? { dedupeContains: order.external_ref }
        : {}),
      // A MarketTime PO is the retailer's own number, not a unique id — see
      // fishbowlCustomerPo(). The recordID above stays the unique key.
      dedupeExactScopedToCustomer: order.source === "markettime",
      preflight,
      orderFields: opts.orderFields,
    },
  );

  // Stamp the order. The estimate columns are a fresh migration — fall back
  // to the base stamp until it's pushed.
  const now = new Date().toISOString();
  const baseStamp = {
    fishbowl_entered_at: now,
    fishbowl_entered_by: `${enteredBy} (estimate ${soNum})`,
  };
  let { error: updateError } = await admin
    .from("orders")
    .update({
      ...baseStamp,
      fishbowl_estimate_num: soNum,
      fishbowl_estimate_at: now,
      // A push that went out over a stock hold is the one a human most wants
      // to find again later; clear the column otherwise so it always reads as
      // "the state of the last push".
      fishbowl_stock_hold:
        stock && stock.blocking.length > 0 ? stockHoldMessage(stock) : null,
    })
    .eq("id", order.id);
  if (updateError) {
    ({ error: updateError } = await admin
      .from("orders")
      .update({ ...baseStamp, fishbowl_estimate_num: soNum, fishbowl_estimate_at: now })
      .eq("id", order.id));
  }
  if (updateError) {
    ({ error: updateError } = await admin
      .from("orders")
      .update(baseStamp)
      .eq("id", order.id));
  }
  if (updateError) {
    throw new Error(
      `Estimate ${soNum} was created in Fishbowl, but stamping the order failed: ${updateError.message}`,
    );
  }

  return { soNum, soId, created, qbClass, stock };
}

/**
 * Record a stock hold on the order so it is visible on the Orders page rather
 * than only in a cron's JSON. Silent no-op until the column exists.
 */
export async function recordStockHold(
  admin: SupabaseClient,
  orderId: string,
  check: StockCheck,
): Promise<void> {
  await admin
    .from("orders")
    .update({ fishbowl_stock_hold: stockHoldMessage(check) })
    .eq("id", orderId);
}

/**
 * A holiday prebook ops may already have keyed by hand.
 *
 * createEstimate's dedupe looks for our own Customer PO (`<ref>-PREBOOK`), but
 * every prebook entered before the push existed carries whatever PO ops typed:
 * "24511 SHIP 10.1", "24524-EM". Those would never match, and the push would
 * book a second SO for the same reservation. So before pushing one, look for
 * any SO for the same customer, dated from the day before the prebook, that
 * carries one of its parts. Finding one is a refusal, not a guess: the person
 * marks the order as entered instead.
 */
export async function existingPrebookSo(
  order: StorefrontOrder,
  customerName: string,
): Promise<string | null> {
  const parts = Array.from(
    new Set(
      (order.items ?? [])
        .map((it) => String(it.part ?? "").trim())
        .filter((p) => /^[A-Za-z0-9._-]+$/.test(p)),
    ),
  );
  if (parts.length === 0) return null;
  const since = new Date(new Date(order.created_at).getTime() - 86400_000);
  if (Number.isNaN(since.getTime())) return null;
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  const rows = await runDataQuery(`
    SELECT DISTINCT so.num AS num, so.customerPO AS po
    FROM so
    JOIN customer c ON c.id = so.customerId
    JOIN soitem i ON i.soId = so.id
    WHERE c.name = ${q(customerName)}
      AND so.dateCreated >= ${q(since.toISOString().slice(0, 10))}
      AND i.productNum IN (${parts.map(q).join(", ")})
    ORDER BY so.num`);
  if (rows.length === 0) return null;
  return rows
    .map((r) => `SO ${String(r.num)}${r.po ? ` (PO ${String(r.po)})` : ""}`)
    .join(", ");
}
