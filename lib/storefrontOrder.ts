/**
 * Storefront order shape (the wholesale project's `orders` table) plus the
 * display helpers shared by the Purchases list and the order-detail invoice.
 * Read-only here — writes go through the storefront server / the
 * /api/storefront-orders routes (service role).
 */

export type OrderAddress = {
  name?: string;
  company?: string | null;
  line1?: string;
  line2?: string | null;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
};

export type OrderLineItem = {
  line_no?: number;
  type?: string;
  part?: string;
  name?: string;
  form?: string | null;
  price?: number;
  quantity?: number;
  total?: number;
};

export type OrderDiscount = { type?: string; label?: string; amount?: number };

/**
 * Placeholder "part numbers" that marketplaces send in place of a real SKU.
 *
 * MarketTime's Direct Order Entry lines carry the literal string "None" as the
 * item number with the whole order value on one line — a rep keyed a dollar
 * amount, not products. It reads as a part number to any truthiness check
 * (`"None"` is a non-empty string), so such an order looked pushable and would
 * have gone to Fishbowl as a line with ProductNumber "None", which is not a
 * part in this instance. An order like that has to be hand-keyed against real
 * SKUs; the right behaviour is to hold it back, not to import a fiction.
 */
const PLACEHOLDER_PARTS = new Set(["none", "n/a", "na", "-", "--", "tbd", "null"]);

export function isRealPart(part: string | null | undefined): boolean {
  const p = (part ?? "").trim();
  return p.length > 0 && !PLACEHOLDER_PARTS.has(p.toLowerCase());
}


export type StorefrontOrder = {
  id: string;
  created_at: string;
  number?: number | null;
  store?: string | null;
  channel?: "d2c" | "wholesale" | string;
  status?: string;
  payment_status?: string;
  payment_terms?: string | null;
  sales_rep?: string | null;
  business_name?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  ship_to?: OrderAddress | null;
  bill_to?: OrderAddress | null;
  subtotal?: number;
  shipping?: number;
  /** Gift-mailer upcharge (Sassy D2C). > 0 = pack in the pink mailer. In
   *  total, not in subtotal. Absent on rows read before the column existed. */
  packaging?: number;
  /** Shopper chose the pink gift mailer — pack in it even when packaging is
   *  0 (free over $50). */
  gift_mailer?: boolean;
  tax?: number;
  discount?: number;
  discounts?: OrderDiscount[] | null;
  total?: number;
  items?: OrderLineItem[] | null;
  note?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  /** Deep-link shipment tracking, recorded from the Purchases order-detail
   *  view. carrier: 'usps' | 'ups' | 'fedex'. No carrier API — we link out
   *  to the carrier's own page (see lib/tracking.ts). */
  carrier?: string | null;
  tracking_code?: string | null;
  shipped_at?: string | null;
  /** Fishbowl SO dateFirstShip — the marketplace "ship by" date, captured by
   *  the reconciliation cron. The target; shipped_at is what actually happened.
   *  Column added in migration 20260813000000 — treat as optional. */
  scheduled_ship_date?: string | null;
  /** Fishbowl entry stamp — set from the Purchases view once the order's
   *  details are keyed into Fishbowl. The fulfillment gate that replaces the
   *  old `approved_*` columns. */
  fishbowl_entered_at?: string | null;
  fishbowl_entered_by?: string | null;
  /** Set when the order was pushed to Fishbowl as an estimate via the API
   *  (the SO number, separate from Customer PO). Columns exist only once the wholesale
   *  project has them added — treat as optional. */
  fishbowl_estimate_num?: string | null;
  /** Taken off the page; archived_by null = the September clean-up. */
  archived_at?: string | null;
  archived_by?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancel_reason?: string | null;
  fishbowl_estimate_at?: string | null;
  /** Where the order originated: 'storefront' (checkout) or 'faire'. */
  source?: string | null;
  /** Marketplace order id (Faire display id) — the sync cron's dedupe key. */
  external_ref?: string | null;
  /** The RETAILER's own PO, as the marketplace printed it — a different
   *  identifier from external_ref, and the one a human types when keying the
   *  order into Fishbowl by hand (migration 20260909020000). */
  external_po?: string | null;
  /** Why the Fishbowl push was held back on Point B stock, or pushed over a
   *  hold anyway. Null = no stock problem at the last attempt. Migration
   *  20260922010000 — treat as optional. */
  fishbowl_stock_hold?: string | null;
  /** Marketplace orders: the exact Fishbowl customer name the estimate books
   *  under (matcher-stamped). Null = no match on file → flagged, not pushed. */
  fishbowl_customer?: string | null;
  fishbowl_customer_id?: string | null;
  [key: string]: unknown;
};

/** Human-facing order number: SASSY-#### / NI-####. Marketplace orders use the
 *  marketplace id with a source suffix (the Customer PO convention already
 *  established in Fishbowl): Faire → -FAIRE (e.g. GQXAWDBFQS-FAIRE), MarketTime
 *  → -MKTTIME. Legacy rows placed before `store` was tracked fall back to
 *  SO-####. */
export function orderRef(
  o: Pick<StorefrontOrder, "store" | "number" | "id"> &
    Partial<Pick<StorefrontOrder, "source" | "external_ref">>,
): string {
  if (o.external_ref) {
    if (o.source === "faire") return `${o.external_ref}-FAIRE`;
    if (o.source === "markettime") return `${o.external_ref}-MKTTIME`;
    if (o.source === "prebook") return `${o.external_ref}-PREBOOK`;
  }
  if (o.number == null) return o.id ? o.id.slice(0, 8) : "—";
  const prefix = o.store === "ni" ? "NI" : o.store === "sassy" ? "SASSY" : "SO";
  return `${prefix}-${o.number}`;
}

/**
 * A retailer PO we are willing to put on a Fishbowl SO.
 *
 * Long enough not to collide, and restricted to the characters real POs use —
 * all 41 MarketTime POs on file are 5–12 characters of letters, digits and
 * dashes (`LK7057716H`, `219-6258218N`, `JD917`). Anything outside that is
 * free text someone typed into the PO box, and belongs nowhere near an
 * identifier we dedupe on.
 */
const safeRetailerPo = (po: string | null | undefined): string | null => {
  const v = (po ?? "").trim();
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{3,24}$/.test(v) ? v : null;
};

/** Website Customer PO keeps the brand at the end and the shipping channel
 * at the start. Only use older formats for exact lookups and retries. */
export function storefrontPoRefs(o: Pick<StorefrontOrder, "store" | "number" | "id" | "source" | "channel">) {
  if ((o.source && o.source !== "storefront") || o.number == null) return null;
  const suffix = o.store === "ni" ? "NI" : o.store === "sassy" ? "SA" : null;
  if (!suffix) return null;
  const brandPo = `${o.number}-${suffix}`;
  const channel = o.channel === "d2c" ? "D2C" : o.channel === "wholesale" ? "B2B" : null;
  return {
    po: channel ? `${channel}-${brandPo}` : brandPo,
    previous: channel ? [brandPo, orderRef(o)] : [orderRef(o)],
  };
}

/**
 * The Customer PO an order carries INTO Fishbowl — which is not always the
 * app's own reference.
 *
 * MarketTime hands us two different identifiers and we were writing the wrong
 * one. `external_ref` is MarketTime's internal recordID (32850850); the
 * retailer's own PO (22604073) is what the retailer wrote on the order, what
 * they will look for on their invoice, and — read live 2026-09-22 — what ops
 * actually keys when they enter one of these by hand: all nine hand-keyed
 * MarketTime SOs in the recent window carry `<retailerPO>-MKTTIME`
 * (LK7057716H-MKTTIME, JD917-MKTTIME, CP3195584B-MKTTIME), against 31 of ours
 * carrying the recordID. The house convention is the retailer's PO; our pushes
 * were the exception.
 *
 * The recordID doesn't stop being useful — it is globally unique where a PO is
 * only probably unique — so it stays the dedupe anchor (`dedupeContains` in
 * createEstimate) and the app's own display ref. It simply isn't what belongs
 * in the Customer PO box.
 *
 * Faire is unchanged: its display id IS the retailer-facing order id, and it's
 * what ops keys too.
 */
export function fishbowlCustomerPo(
  o: Pick<StorefrontOrder, "store" | "number" | "id" | "channel"> &
    Partial<Pick<StorefrontOrder, "source" | "external_ref" | "external_po">>,
): string {
  if (o.source === "markettime" && o.external_ref) {
    const po = safeRetailerPo(o.external_po);
    return `${po ?? o.external_ref}-MKTTIME`;
  }
  return storefrontPoRefs(o)?.po ?? orderRef(o);
}

/** The order's origin, unified across the two columns that carry it: marketplace
 *  orders are identified by `source` (faire/markettime), storefront orders by
 *  `store` (sassy/ni). `source` wins so a marketplace order is never misfiled
 *  under a store. Legacy rows with neither return null (only shown under "All"). */
export type OrderSourceKey = "markettime" | "faire" | "prebook" | "sassy" | "ni";

/**
 * Orders that came in from another system rather than a storefront checkout:
 * Faire, MarketTime, and holiday prebooks (lib/prebookOrders.ts). They share
 * one rule in the Fishbowl push: they book ONLY under their matched or
 * assigned real customer, never the storefront pilot customer, and they carry
 * no store-collected tax or shipping (Subtotal line, tax "None").
 */
export const IMPORTED_SOURCES = ["faire", "markettime", "prebook"] as const;

export function isImportedOrder(o: Pick<StorefrontOrder, "source">): boolean {
  return (IMPORTED_SOURCES as readonly string[]).includes(o.source ?? "");
}

export function orderSource(
  o: Pick<StorefrontOrder, "source" | "store">,
): OrderSourceKey | null {
  if (o.source === "markettime") return "markettime";
  if (o.source === "faire") return "faire";
  if (o.source === "prebook") return "prebook";
  if (o.store === "ni") return "ni";
  if (o.store === "sassy") return "sassy";
  return null;
}

export const ORDER_SOURCE_LABELS: Record<OrderSourceKey, string> = {
  markettime: "MarketTime",
  faire: "Faire",
  prebook: "Holiday prebook",
  sassy: "Sassy",
  ni: "Natural Inspirations",
};

export type InvoiceLine = {
  lineNo: number;
  kind: "Sale" | "Discount" | "Shipping" | "Packaging";
  part: string;
  description: string;
  unitPrice: number | null;
  quantity: number | null;
  amount: number;
};

/**
 * Compose the invoice's typed line list: sale lines from `items`, then
 * discount lines (structured `discounts`, or a rolled-up `discount`), then
 * a shipping line. Tolerant of legacy item rows that predate line_no/type.
 */
export function composeInvoiceLines(o: StorefrontOrder): InvoiceLine[] {
  const lines: InvoiceLine[] = [];
  let n = 0;

  for (const it of o.items ?? []) {
    n += 1;
    const qty = it.quantity ?? null;
    const unit = it.price ?? null;
    const amount =
      it.total ?? (unit != null && qty != null ? unit * qty : 0);
    lines.push({
      lineNo: it.line_no ?? n,
      kind: "Sale",
      part: it.part ?? "—",
      description: it.form ? `${it.name ?? ""} · ${it.form}` : it.name ?? "—",
      unitPrice: unit,
      quantity: qty,
      amount,
    });
  }

  const discountList: OrderDiscount[] =
    o.discounts && o.discounts.length
      ? o.discounts
      : o.discount && o.discount > 0
        ? [{ type: "discount", label: "Discount", amount: o.discount }]
        : [];
  for (const d of discountList) {
    n += 1;
    lines.push({
      lineNo: n,
      kind: "Discount",
      part: "—",
      description: d.label ?? "Discount",
      unitPrice: null,
      quantity: null,
      amount: -Math.abs(d.amount ?? 0),
    });
  }

  if (o.gift_mailer || Number(o.packaging ?? 0) > 0) {
    n += 1;
    lines.push({
      lineNo: n,
      kind: "Packaging",
      part: "—",
      description: "Gift mailer",
      unitPrice: null,
      quantity: null,
      amount: Number(o.packaging ?? 0),
    });
  }

  if (o.shipping != null && o.shipping > 0) {
    n += 1;
    lines.push({
      lineNo: n,
      kind: "Shipping",
      part: "—",
      description: "Shipping",
      unitPrice: null,
      quantity: null,
      amount: o.shipping,
    });
  }

  return lines;
}

/** Where an order sits in the fulfillment pipeline, derived from its columns.
 *  Precedence mirrors the workflow: cancelled → shipped (has a tracking
 *  number) → needs tracking (in Fishbowl, not yet shipped) → needs Fishbowl
 *  entry. `badge` is the Tailwind bg+text for the status pill. */
export type FulfillmentKey =
  | "needs-fishbowl"
  | "needs-tracking"
  | "shipped"
  | "cancelled";

export function fulfillmentState(o: StorefrontOrder): {
  key: FulfillmentKey;
  label: string;
  badge: string;
} {
  if (o.status === "cancelled")
    return { key: "cancelled", label: "Cancelled", badge: "bg-gray-100 text-gray-500" };
  if (o.tracking_code)
    return { key: "shipped", label: "Shipped", badge: "bg-emerald-50 text-emerald-700" };
  if (o.fishbowl_entered_at)
    return { key: "needs-tracking", label: "Needs tracking", badge: "bg-sky-50 text-sky-700" };
  return { key: "needs-fishbowl", label: "Needs Fishbowl", badge: "bg-rose-50 text-rose-700" };
}
