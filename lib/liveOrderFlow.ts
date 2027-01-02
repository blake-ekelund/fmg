import { intake, type Channel, type Path, type StepId } from "@/lib/orderFlow";
import { stageOf } from "@/lib/orderStage";
import { addYmdDays, bucketDate, fmtYmd, zonedInstant, zonedYmd } from "@/lib/reports/dates";
import { fishbowlCustomerPo, orderRef, orderSource, storefrontPoRefs, type StorefrontOrder } from "@/lib/storefrontOrder";

// The reporting boundary belongs to Order Flow only. Orders and Accounting
// retain the full history, including the complete first Amazon settlement.
const firstDay = { y: 2026, m: 12, d: 1 };
export const FLOW_START = fmtYmd(firstDay);
export const FLOW_START_AT = zonedInstant(firstDay, 0, 0).toISOString();

export function flowCutoff(asOf: string, days: number) {
  if (!days) return FLOW_START;
  const from = fmtYmd(addYmdDays(zonedYmd(new Date(asOf)), 1 - days));
  return from < FLOW_START ? FLOW_START : from;
}

export type State = "attention" | "waiting" | "verify";
export type Decision = { step: StepId; state: State; reason: string };
export type FlowItem = Decision & {
  id: string;
  ref: string;
  channel: Channel;
  path: Path;
  date: string;
  href: string;
  po?: string;
  so?: string;
  payout?: string;
  // Amazon is worked one period at a time. Null means the report is missing
  // or has no usable order IDs. A period must never count as one sale.
  orderIds?: string[] | null;
  partialPeriod?: boolean;
  // A parallel check has no completion signal in FMG. Keep it out of the
  // primary stage totals and label it separately in the relevant queue.
  check?: StepId;
};
export type FlowSnapshot = {
  items: FlowItem[];
  asOf: string;
  fishbowlAt: string | null;
  amazon: "ready" | "restricted" | "unavailable";
  faire: "ready" | "restricted" | "unavailable";
};
export type PortalOrder = StorefrontOrder & {
  invoice_sent_at?: string | null;
  invoice_due_at?: string | null;
  shipped_email_at?: string | null;
  charged_at?: string | null;
};
export type SalesOrder = {
  id: number; num: string; customerpo: string | null; status: string | null;
  datecompleted: string | null;
  label?: boolean; shipped?: boolean;
};
export type FaireReceipt = { display_id: string; paid_at: string | null; qbo_entered_at: string | null };
export type Timing = { now: number; today: string; fishbowlAt: string | null };

export function routeFor(o: PortalOrder) {
  if (!(Date.parse(o.created_at) >= Date.parse(FLOW_START_AT))) return null;
  const channel = orderSource(o);
  if (!channel || channel === "prebook" || o.archived_at || o.cancelled_at ||
    /^(cancelled|canceled|voided|refunded)$/i.test(o.status ?? "")) return null;
  if (channel === "faire" || channel === "markettime") return { channel, path: channel };
  if (o.source && o.source !== "storefront") return null;
  if (o.channel === "wholesale") return { channel, path: "wholesale" } as const;
  if (o.channel === "d2c" && o.payment_status === "paid") return { channel, path: "d2c" } as const;
  return null;
}

export function salesNumber(o: PortalOrder) {
  return o.fishbowl_estimate_num?.trim() ||
    o.fishbowl_entered_by?.match(/^Reconciled from Fishbowl SO ([\w.-]+)$/i)?.[1] ||
    o.fishbowl_entered_by?.match(/\(estimate ([\w.-]+)\)$/i)?.[1];
}

export function poKeys(o: PortalOrder) {
  const keys = [fishbowlCustomerPo(o), orderRef(o), ...(storefrontPoRefs(o)?.previous ?? [])];
  if (o.source === "faire" || o.source === "markettime") {
    for (const id of [o.external_po, o.external_ref]) {
      if (id && /^[\w./-]{5,40}$/.test(id)) keys.push(id);
    }
  }
  return [...new Set(keys)];
}

// A stamped number takes precedence. Never choose between duplicates by age.
export function salesIndex(rows: SalesOrder[]) {
  const nums = new Map<string, SalesOrder>();
  const pos = new Map<string, SalesOrder[]>();
  for (const so of rows) {
    nums.set(so.num, so);
    if (so.customerpo) pos.set(so.customerpo, [...(pos.get(so.customerpo) ?? []), so]);
  }
  return (o: PortalOrder) => {
    const num = salesNumber(o);
    const direct = nums.get(num || orderRef(o));
    if (direct) return direct;
    const hits = [...new Set(poKeys(o).flatMap((k) => pos.get(k) ?? []))];
    if (hits.length > 1 || (num && hits.length)) return "ambiguous" as const;
    return hits[0] as SalesOrder | undefined;
  };
}

function progress(o: PortalOrder, path: Path, so: SalesOrder | "ambiguous" | undefined,
  receipt: FaireReceipt | undefined, time: Timing): Decision & { check?: StepId } {
  const decide = (step: StepId, state: State, reason: string): Decision => ({ step, state, reason });
  const hours = (date?: string | null) => (time.now - Date.parse(date || o.created_at)) / 3600000;
  const late = !!o.scheduled_ship_date && o.scheduled_ship_date.slice(0, 10) < time.today;
  const tracked = !!o.tracking_code?.trim();
  if (so === "ambiguous") return decide("checks", "attention", "Conflicting Fishbowl matches. Check the PO and sales order before issuing.");
  const stage = stageOf(so?.status);
  if (so && stage === "cancelled") return decide("checks", "attention", "Fishbowl shows a cancelled or void sale. Check the portal order and any replacement SO.");
  if (tracked && (o.shipped_at || !so || stage === "completed")) {
    if (path === "markettime") return {
      ...decide("confirmMT", "verify", "Tracking is in FMG. Confirm the shipment in MarketTime. FMG cannot see that update."),
      check: "mtCash",
    };
    if (path === "faire") {
      if (receipt?.qbo_entered_at) return decide("bank", "verify", "Marked entered in QuickBooks. Verify the bank deposit.");
      if (receipt?.paid_at) return decide("faireCash", "attention", "Faire shows a payout. Check the payment and the unmarked QuickBooks entry.");
      return decide("confirmFaire", "verify", "Check the shipment and payout schedule in Faire. FMG has tracking but no visible payout confirmation.");
    }
    if (path === "wholesale" && o.payment_status !== "paid" && !o.charged_at) {
      if (o.invoice_due_at && Date.parse(o.invoice_due_at) > time.now) {
        return decide("bill", "waiting", "Invoice due " + o.invoice_due_at.slice(0, 10) + ".");
      }
      if (o.invoice_sent_at || o.invoice_due_at) return decide("bill", "attention", "Check the open invoice and any prior payment before collection.");
      if (!o.shipped_at || hours(o.shipped_at) >= 24) return decide("bill", "attention", "Shipped without an invoice recorded. Verify billing settings and previous payments.");
      return decide("bill", "waiting", "Awaiting the daily billing run. Check billing settings if still open tomorrow.");
    }
    if (path === "d2c" && !o.shipped_email_at) return {
      ...decide("notify", "verify", "No shipment email is recorded. Check delivery before resending."), check: "stripe",
    };
    return decide("stripe", "verify", "Payment recorded. Verify the corresponding Stripe payout and invoice.");
  }
  if (tracked || o.shipped_at || so?.shipped || stage === "completed") {
    const delayed = hours(o.shipped_at || so?.datecompleted) >= 1;
    return decide("tracking", delayed || tracked ? "attention" : "waiting",
      tracked ? "Check the ship date and Fishbowl status against the tracking number."
        : delayed ? "Shipped or fulfilled without tracking in FMG. Check cartons and the carrier." : "Awaiting tracking sync.");
  }
  if (so) {
    if (stage === "estimate") return decide("issue", "attention", "Review the Fishbowl estimate and issue it when ready.");
    if (so.label || /packed/i.test(so.status ?? "")) return decide("finalize", "attention", "Label or packing recorded. Verify dispatch and freight before finalizing.");
    if (!so.status) return decide("checks", "attention", "The matched sales order has no status. Check Fishbowl.");
    const warehouse = /progress|pick/i.test(so.status);
    return decide(warehouse ? "pack" : "dispatch", late ? "attention" : "waiting",
      "Fishbowl shows " + so.status + ". " + (late ? "Ship-by date passed. Check Point B." : "Point B acceptance is not confirmed here."));
  }
  if (o.fishbowl_entered_at || salesNumber(o)) {
    const fresh = !!time.fishbowlAt && Date.parse(o.fishbowl_entered_at || o.fishbowl_estimate_at || o.created_at) > Date.parse(time.fishbowlAt);
    return decide("estimate", fresh && !late ? "waiting" : "attention", fresh && !late
      ? "Entered since the last Fishbowl sync. Waiting for the sales order."
      : "Entry recorded without a matching synced SO. Check Fishbowl before re-entering.");
  }
  if (o.fishbowl_stock_hold) return decide("checks", "attention", "Stock hold. Check inventory and the held items.");
  if ((path === "faire" || path === "markettime") && !o.fishbowl_customer && !o.fishbowl_customer_id) {
    return decide("checks", "attention", "Match the marketplace customer before entry.");
  }
  if (late || hours() >= 1) return decide("checks", "attention", "No Fishbowl entry after an hour or past ship-by. Check the account, stock and existing orders.");
  return decide("estimate", "waiting", "Awaiting Fishbowl entry. The estimate sweep runs every 15 minutes.");
}

export function classifyOrder(o: PortalOrder, match: ReturnType<typeof salesIndex>, time: Timing,
  receipts: Map<string, FaireReceipt>): FlowItem | null {
  const route = routeFor(o);
  if (!route) return null;
  const so = match(o);
  const receipt = route.path === "faire" ? receipts.get(o.external_ref || "") : undefined;
  return {
    ...route, ...progress(o, route.path, so, receipt, time),
    id: o.id, ref: orderRef(o), date: bucketDate(o.created_at, "day")!,
    po: (so && so !== "ambiguous" && (route.channel === "ni" || route.channel === "sassy")
      ? so.customerpo : o.external_po) || undefined,
    so: so && so !== "ambiguous" ? so.num : salesNumber(o),
    href: "/storefronts/purchases/" + encodeURIComponent(o.id),
    payout: receipt ? "/accounting/faire-payouts/" + encodeURIComponent(receipt.display_id) : undefined,
  };
}

export function amazonOrderIds(text: string, postedSince?: string): string[] | null {
  const lines = text.replace(/^\uFEFF/, "").trimStart().split(/\r?\n/);
  const fields = lines[0].toLowerCase().split("\t").map((v) => v.trim());
  const type = fields.indexOf("transaction-type");
  const order = fields.indexOf("order-id");
  const posted = fields.indexOf("posted-date");
  const timestamp = fields.indexOf("posted-date-time");
  if (type < 0 || order < 0) return null;
  const ids = new Set<string>();
  for (const line of lines.slice(1)) {
    const data = line.split("\t");
    if (data[type]?.trim().toLowerCase() !== "order") continue;
    if (postedSince) {
      const date = (data[posted]?.trim() || data[timestamp]?.trim() || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      if (date < postedSince) continue;
    }
    const id = data[order]?.trim();
    if (!id || !/^[A-Za-z0-9-]{4,40}$/.test(id)) return null;
    ids.add(id);
  }
  return [...ids];
}

export function totals(rows: FlowItem[]) {
  let orders = 0, periods = 0;
  const unique = new Set<string>();
  for (const item of rows) {
    if (item.channel !== "amazon") orders++;
    else if (item.orderIds?.length) item.orderIds.forEach((id) => unique.add(id));
    else periods++;
  }
  return { orders: orders + unique.size, periods };
}

export function stepRows(rows: FlowItem[], step: StepId) {
  return rows.filter((item) => item.step === step || item.check === step ||
    (intake[item.path] === step && item.step !== "upload") ||
    (step === "report" && item.channel === "amazon" && item.step !== "upload"));
}
