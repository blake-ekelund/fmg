"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PackageX,
  Printer,
  ShieldCheck,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  composeInvoiceLines,
  fulfillmentState,
  isImportedOrder,
  orderRef,
  type OrderAddress,
  type StorefrontOrder,
} from "@/lib/storefrontOrder";
import { describeStockIssue, type StockCheck } from "@/lib/orderStockCheck";
import type { Divergence } from "@/lib/fishbowlDivergence";
import { CARRIER_OPTIONS, carrierLabel, trackingUrl } from "@/lib/tracking";
import PageMeta from "@/components/PageMeta";
import { DetailSkeleton } from "@/components/Skeletons";
import CancelOrdersDialog from "./CancelOrdersDialog";

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const money = (n?: number | null) =>
  n == null ? "—" : `$${Number(n).toFixed(2)}`;

export default function OrderDetailPage({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<StorefrontOrder | null>(null);
  /** UPC by part number — internal detail appended to line descriptions. */
  const [upcs, setUpcs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/storefront-orders/${orderId}`, {
        headers: await authHeader(),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setOrder(json.order as StorefrontOrder);
      setUpcs((json.upcs as Record<string, string>) ?? {});
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [orderId]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  /** One PATCH to the order; refreshes local state on success. Returns
   *  whether it saved so callers (e.g. the shipment editor) can react. */
  const patchOrder = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      setSaving(true);
      try {
        const res = await fetch(`/api/storefront-orders/${orderId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(await authHeader()),
          },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error ?? `Failed (${res.status})`);
          return false;
        }
        setError(null);
        setOrder(json.order as StorefrontOrder);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [orderId]
  );

  const enterFishbowl = () => patchOrder({ action: "enter-fishbowl" });
  const clearFishbowl = () => patchOrder({ action: "clear-fishbowl" });

  /** Estimate pilot: push this order into Fishbowl as an Estimate under one
   *  of the two TEST customers (the API allowlists them). */
  const [estimateCustomer, setEstimateCustomer] = useState("TEST CUSTOMER #1");
  const [pushing, setPushing] = useState(false);
  /** Set when Point B is short — the push was refused, and this is what the
   *  person needs to see before deciding to override it. */
  const [stockHold, setStockHold] = useState<StockCheck | null>(null);
  const pushEstimate = async (ignoreStock = false) => {
    setPushing(true);
    try {
      const res = await fetch(`/api/storefront-orders/${orderId}/estimate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ customerName: estimateCustomer, ignoreStock }),
      });
      const json = await res.json();
      if (res.status === 409 && json?.stockHold) {
        setStockHold(json.stockHold as StockCheck);
        setError(null);
        return;
      }
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setStockHold(null);
      setOrder(json.order as StorefrontOrder);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPushing(false);
    }
  };
  const [cancelOpen, setCancelOpen] = useState(false);
  const saveTracking = (carrier: string, tracking_code: string) =>
    patchOrder({ action: "set-tracking", carrier, tracking_code });
  const clearTracking = () => patchOrder({ action: "clear-tracking" });

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <DetailSkeleton label="Loading order…" />
      </div>
    );
  }

  if (error && !order) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-6">
        <BackLink />
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          {error}
        </div>
      </div>
    );
  }

  if (!order) return null;

  const wholesale = order.channel === "wholesale";
  // Imported orders (Faire, MarketTime, prebooks) book under a real customer.
  const isMarketplace = isImportedOrder(order);
  const lines = composeInvoiceLines(order);
  const inFishbowl = Boolean(order.fishbowl_entered_at);
  const fulfillment = fulfillmentState(order);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <PageMeta
        title={`Order ${orderRef(order)}`}
        description="Invoice, Fishbowl estimate, and shipping for this order."
      />
      {/* Action bar — hidden when printing */}
      <div className="flex items-center justify-between gap-3 print:hidden">
        <BackLink />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => void patchOrder({ action: order.archived_at ? "unarchive" : "archive" })}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
          >
            {order.archived_at ? "Restore from archive" : "Archive"}
          </button>
          {order.status === "cancelled" ? (
            <button
              type="button"
              onClick={() => void patchOrder({ action: "uncancel" })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Undo cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCancelOpen(true);
              }}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Cancel order
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
          >
            <Printer size={14} /> Print
          </button>
          {inFishbowl ? (
            <button
              type="button"
              onClick={clearFishbowl}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Undo Fishbowl
            </button>
          ) : (
            <>
              {/* Storefront orders: estimate pilot books under a TEST customer.
                  Marketplace orders: books under the matched/assigned real
                  customer — the server enforces it. */}
              {!isMarketplace ? (
                <select
                  value={estimateCustomer}
                  onChange={(e) => setEstimateCustomer(e.target.value)}
                  disabled={pushing}
                  className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs text-gray-700 focus:border-gray-400 focus:outline-none"
                >
                  <option>TEST CUSTOMER #1</option>
                  <option>TEST CUSTOMER #2</option>
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => pushEstimate()}
                disabled={
                  pushing ||
                  saving ||
                  (isMarketplace && !order.fishbowl_customer?.trim())
                }
                title={
                  isMarketplace && !order.fishbowl_customer?.trim()
                    ? "Assign a Fishbowl customer first"
                    : undefined
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {pushing ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                {isMarketplace && order.fishbowl_customer
                  ? `Create estimate — ${order.fishbowl_customer}`
                  : "Create Fishbowl estimate"}
              </button>
              <button
                type="button"
                onClick={enterFishbowl}
                disabled={saving || pushing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                Mark manually
              </button>
            </>
          )}
        </div>
      </div>

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          {error}
        </div>
      ) : null}

      {order.status === "cancelled" ? (
        <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700 print:hidden">
          <p className="font-medium text-gray-900">
            Cancelled
            {order.cancelled_at ? ` on ${new Date(order.cancelled_at).toLocaleDateString()}` : ""}
            {order.cancelled_by ? ` by ${order.cancelled_by}` : ""}
          </p>
          {order.cancel_reason ? <p className="mt-0.5">{order.cancel_reason}</p> : null}
          <p className="mt-1 text-xs text-gray-500">FMG won&apos;t enter it in Fishbowl, email the customer about shipping or charge a card for it.</p>
        </div>
      ) : null}
      {order.archived_at ? (
        <p className="text-xs text-gray-500 print:hidden">This order is archived, so it&apos;s off the Orders list.</p>
      ) : null}
      {cancelOpen ? (
        <CancelOrdersDialog
          orders={[order]}
          busy={saving}
          error={error}
          onConfirm={async (reason) => {
            if (await patchOrder({ action: "cancel", reason })) setCancelOpen(false);
          }}
          onClose={() => setCancelOpen(false)}
        />
      ) : null}

      {/* Point B is short — the push was refused, with the way out. */}
      {stockHold ? (
        <StockHoldCard
          check={stockHold}
          busy={pushing}
          onOverride={() => pushEstimate(true)}
          onDismiss={() => setStockHold(null)}
        />
      ) : null}

      {/* Marketplace orders: which Fishbowl customer the estimate books under */}
      {isMarketplace ? (
        <MarketplaceCustomerCard order={order} busy={saving} onPatch={patchOrder} />
      ) : null}

      {/* Does Fishbowl still say what the marketplace said? Nothing else asks. */}
      {order.source === "faire" || order.source === "markettime" ? <FishbowlCheckCard orderId={orderId} inFishbowl={inFishbowl} /> : null}

      {/* Invoice — `print-document` is the only thing that prints (globals.css) */}
      <div className="print-document rounded-2xl border border-gray-200 bg-white p-8">
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 pb-5">
          <div>
            <h1 className="font-mono text-2xl font-semibold tracking-tight text-gray-900">
              {orderRef(order)}
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              {new Date(order.created_at).toLocaleDateString(undefined, {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span
              className={
                wholesale
                  ? "inline-flex rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700"
                  : "inline-flex rounded-full bg-pink-50 px-2.5 py-0.5 text-[11px] font-medium text-pink-700"
              }
            >
              {order.channel ?? "—"}
            </span>
            {order.payment_status && order.payment_status !== "paid" ? (
              <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                {order.payment_status === "unpaid"
                  ? "unpaid · test mode"
                  : order.payment_status}
              </span>
            ) : null}
            <span
              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${fulfillment.badge}`}
            >
              {fulfillment.label}
            </span>
          </div>
        </div>

        {/* Bill to / Ship to. Unpaid D2C rows are checkout-starts — Stripe
            only delivers the buyer's name/email/addresses when payment
            completes, so until then say that instead of looking broken. */}
        <div className="grid grid-cols-2 gap-6 py-5">
          {order.channel === "d2c" &&
          order.payment_status !== "paid" &&
          !order.ship_to ? (
            <div className="col-span-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Checkout started but not paid — buyer name, email, and addresses
              arrive automatically when Stripe confirms payment. If it stays
              unpaid, this is an abandoned cart.
            </div>
          ) : (
            <>
              <AddressBlock
                title="Bill to"
                addr={order.bill_to}
                fallback={
                  wholesale
                    ? order.business_name ?? order.contact_name ?? "—"
                    : order.contact_name ?? order.email ?? "—"
                }
              />
              <AddressBlock
                title="Ship to"
                addr={order.ship_to}
                fallback="Confirmed by email"
              />
            </>
          )}
        </div>

        {/* Meta */}
        <div className="grid grid-cols-3 gap-4 border-y border-gray-100 py-4 text-sm">
          <Meta label="Sales rep" value={order.sales_rep ?? "—"} />
          <Meta label="Payment terms" value={order.payment_terms ?? "—"} />
          <Meta
            label="Contact"
            value={order.email ?? order.phone ?? "—"}
          />
        </div>

        {/* Shipment — deep-link carrier tracking, recorded once it ships */}
        <Shipment
          order={order}
          saving={saving}
          onSave={saveTracking}
          onClear={clearTracking}
        />

        {/* Line items */}
        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-[10px] uppercase tracking-wider text-gray-400">
              <th className="py-2 pr-2 font-medium">#</th>
              <th className="py-2 pr-2 font-medium">Type</th>
              <th className="py-2 pr-2 font-medium">Product</th>
              <th className="py-2 pr-2 font-medium">Description</th>
              <th className="py-2 pr-2 text-right font-medium">Unit</th>
              <th className="py-2 pr-2 text-right font-medium">Qty</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr
                key={`${l.kind}-${l.lineNo}`}
                className="border-b border-gray-50 last:border-0"
              >
                <td className="py-2 pr-2 tabular-nums text-gray-400">
                  {l.lineNo}
                </td>
                <td className="py-2 pr-2">
                  <span
                    className={
                      l.kind === "Sale"
                        ? "text-gray-600"
                        : l.kind === "Discount"
                          ? "text-emerald-700"
                          : l.kind === "Packaging"
                            ? "font-medium text-pink-600"
                            : "text-gray-500"
                    }
                  >
                    {l.kind}
                  </span>
                </td>
                <td className="py-2 pr-2 font-mono text-xs text-gray-500">
                  {l.part}
                </td>
                <td className="py-2 pr-2 text-gray-900">
                  {l.description}
                  {upcs[l.part] ? (
                    <span className="text-gray-400"> · UPC {upcs[l.part]}</span>
                  ) : null}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums text-gray-600">
                  {l.unitPrice == null ? "—" : money(l.unitPrice)}
                </td>
                <td className="py-2 pr-2 text-right tabular-nums text-gray-600">
                  {l.quantity ?? "—"}
                </td>
                <td className="py-2 text-right font-medium tabular-nums text-gray-900">
                  {money(l.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals */}
        <div className="mt-5 flex justify-end">
          <dl className="w-56 space-y-1.5 text-sm">
            <Total label="Subtotal" value={money(order.subtotal)} />
            {order.discount && order.discount > 0 ? (
              <Total
                label="Discount"
                value={`−${money(order.discount)}`}
                accent
              />
            ) : null}
            <Total
              label="Shipping"
              value={
                order.shipping == null
                  ? "—"
                  : order.shipping === 0
                    ? "Free"
                    : money(order.shipping)
              }
            />
            {order.gift_mailer || Number(order.packaging ?? 0) > 0 ? (
              <Total
                label="Gift mailer"
                value={
                  Number(order.packaging ?? 0) > 0
                    ? money(order.packaging)
                    : "Free"
                }
              />
            ) : null}
            <Total label="Tax" value={money(order.tax ?? 0)} />
            <div className="flex items-baseline justify-between border-t border-gray-200 pt-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Total
              </dt>
              <dd className="text-lg font-bold tabular-nums text-gray-900">
                {money(order.total)}
              </dd>
            </div>
          </dl>
        </div>

        {/* Fishbowl entry — the fulfillment gate that replaces "approved" */}
        <div className="mt-6 border-t border-gray-100 pt-4">
          {inFishbowl ? (
            <div className="flex items-center gap-2 text-sm text-emerald-700">
              <CheckCircle2 size={15} />
              {order.fishbowl_estimate_num ? (
                <>
                  Estimate{" "}
                  <span className="font-mono font-medium">
                    {order.fishbowl_estimate_num}
                  </span>{" "}
                  created in Fishbowl
                </>
              ) : (
                "Entered into Fishbowl"
              )}{" "}
              by{" "}
              <span className="font-medium">
                {order.fishbowl_entered_by ?? "—"}
              </span>{" "}
              on{" "}
              {order.fishbowl_entered_at
                ? new Date(order.fishbowl_entered_at).toLocaleString()
                : "—"}
            </div>
          ) : (
            <div className="text-sm text-gray-400">
              Not yet entered into Fishbowl.
            </div>
          )}
        </div>

        {order.note ? (
          <div className="mt-4 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">
            <span className="font-medium text-gray-600">Note:</span>{" "}
            {order.note}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Shipment tracking — the team records a carrier + tracking number once the
 * order ships, and the saved view links straight to the carrier's own page
 * (no carrier API). The link also prints, so a packing slip carries it.
 */
function Shipment({
  order,
  saving,
  onSave,
  onClear,
}: {
  order: StorefrontOrder;
  saving: boolean;
  onSave: (carrier: string, code: string) => Promise<boolean>;
  onClear: () => Promise<boolean>;
}) {
  const hasTracking = Boolean(order.carrier && order.tracking_code);
  const [editing, setEditing] = useState(!hasTracking);
  const [carrier, setCarrier] = useState(order.carrier ?? "");
  const [code, setCode] = useState(order.tracking_code ?? "");
  const url = trackingUrl(order.carrier, order.tracking_code);

  if (hasTracking && !editing) {
    return (
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 py-4">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            Shipment
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
            <span className="text-gray-900">{carrierLabel(order.carrier)}</span>
            {url ? (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-indigo-600 hover:text-indigo-800 hover:underline"
              >
                {order.tracking_code}
                <ExternalLink size={12} className="print:hidden" />
              </a>
            ) : (
              <span className="font-mono text-gray-700">
                {order.tracking_code}
              </span>
            )}
            {order.shipped_at ? (
              <span className="text-xs text-gray-400">
                · shipped{" "}
                {new Date(order.shipped_at).toLocaleDateString()}
              </span>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="shrink-0 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 print:hidden"
        >
          Edit
        </button>
      </div>
    );
  }

  return (
    <div className="border-b border-gray-100 py-4 print:hidden">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
        Shipment
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <select
          value={carrier}
          onChange={(e) => setCarrier(e.target.value)}
          className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm text-gray-900 focus:border-gray-400 focus:outline-none"
        >
          <option value="">Carrier…</option>
          {CARRIER_OPTIONS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Tracking number"
          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 font-mono text-sm text-gray-900 placeholder:font-sans placeholder:text-gray-400 focus:border-gray-400 focus:outline-none"
        />
        <button
          type="button"
          disabled={saving || !carrier || !code.trim()}
          onClick={async () => {
            if (await onSave(carrier, code.trim())) setEditing(false);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : null}
          Save
        </button>
        {hasTracking ? (
          <>
            <button
              type="button"
              onClick={() => {
                setCarrier(order.carrier ?? "");
                setCode(order.tracking_code ?? "");
                setEditing(false);
              }}
              className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                if (await onClear()) {
                  setCarrier("");
                  setCode("");
                  setEditing(false);
                }
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Clear
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/storefronts/purchases"
      className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900"
    >
      <ArrowLeft size={15} /> Purchases
    </Link>
  );
}

/**
 * Marketplace (Faire/MarketTime) orders: shows which Fishbowl customer the
 * estimate books under — the matcher's verdict, or an amber flag — with an
 * Assign/Change picker that searches ACTIVE Fishbowl customers live
 * (search-on-submit; each search briefly uses a Fishbowl license seat).
 */
function MarketplaceCustomerCard({
  order,
  busy,
  onPatch,
}: {
  order: StorefrontOrder;
  busy: boolean;
  onPatch: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<Array<{ id: string; name: string }> | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  async function search() {
    if (q.trim().length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `/api/storefront-orders/fishbowl-customers?q=${encodeURIComponent(q.trim())}`,
        { headers: await authHeader() },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `Failed (${res.status})`);
      setResults(json.customers ?? []);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : String(e));
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  async function assign(c: { id: string; name: string }) {
    const ok = await onPatch({
      action: "assign-customer",
      customer_name: c.name,
      customer_id: c.id,
    });
    if (ok) {
      setOpen(false);
      setQ("");
      setResults(null);
    }
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
          Fishbowl customer
        </div>
        {order.fishbowl_customer ? (
          <span className="text-sm font-medium text-emerald-700">
            {order.fishbowl_customer}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
            No customer match — assign one so this order can enter Fishbowl
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {order.fishbowl_customer && !order.fishbowl_entered_at ? (
            <button
              type="button"
              onClick={() => onPatch({ action: "clear-customer" })}
              disabled={busy}
              className="text-xs text-gray-400 hover:text-gray-600 disabled:opacity-50"
            >
              Clear
            </button>
          ) : null}
          {!order.fishbowl_entered_at ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
            >
              {order.fishbowl_customer ? "Change customer" : "Assign customer"}
            </button>
          ) : null}
        </div>
      </div>

      {open ? (
        <div className="mt-3 space-y-2 border-t border-gray-100 pt-3">
          <div className="flex items-center gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") search();
              }}
              placeholder="Search Fishbowl customers…"
              className="w-72 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={search}
              disabled={searching || q.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
            >
              {searching ? <Loader2 size={13} className="animate-spin" /> : null}
              Search
            </button>
          </div>
          {searchError ? (
            <div className="text-xs text-red-600">{searchError}</div>
          ) : null}
          {results ? (
            results.length === 0 ? (
              <div className="text-xs text-gray-400">
                No active Fishbowl customers match — create the customer in
                Fishbowl first, then search again.
              </div>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {results.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => assign(c)}
                      disabled={busy}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                    >
                      <span>{c.name}</span>
                      <span className="font-mono text-[11px] text-gray-400">{c.id}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
        {label}
      </div>
      <div className="mt-0.5 text-gray-900">{value}</div>
    </div>
  );
}

function Total({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-gray-500">{label}</dt>
      <dd
        className={`tabular-nums ${accent ? "font-medium text-emerald-700" : "text-gray-700"}`}
      >
        {value}
      </dd>
    </div>
  );
}

function AddressBlock({
  title,
  addr,
  fallback,
}: {
  title: string;
  addr?: OrderAddress | null;
  fallback?: string;
}) {
  const hasAddr = addr && (addr.line1 || addr.city);
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
        {title}
      </div>
      {hasAddr ? (
        <div className="mt-1 space-y-0.5 text-sm text-gray-700">
          {addr!.company ? (
            <div className="font-medium text-gray-900">{addr!.company}</div>
          ) : null}
          {addr!.name ? (
            <div className={addr!.company ? "" : "font-medium text-gray-900"}>
              {addr!.name}
            </div>
          ) : null}
          {addr!.line1 ? <div>{addr!.line1}</div> : null}
          {addr!.line2 ? <div>{addr!.line2}</div> : null}
          <div>
            {[
              [addr!.city, addr!.state].filter(Boolean).join(", "),
              addr!.postal_code,
            ]
              .filter(Boolean)
              .join(" ")}
          </div>
          {addr!.country && addr!.country !== "US" ? (
            <div>{addr!.country}</div>
          ) : null}
          {addr!.phone ? <div className="text-gray-500">{addr!.phone}</div> : null}
          {addr!.email ? <div className="text-gray-500">{addr!.email}</div> : null}
        </div>
      ) : (
        <div className="mt-1 text-sm text-gray-400">{fallback ?? "—"}</div>
      )}
    </div>
  );
}

/**
 * Point B doesn't hold enough to fill this order, so it was not pushed.
 *
 * Shown instead of a red error because a stock hold is a decision waiting to
 * be made, not a fault: wait for the receipt, cut the order, or push anyway
 * and ship short. Ops used to make that decision AFTER the SO existed, by
 * deleting lines out of it (SO 24817, SO 24872) — this moves it before.
 */
function StockHoldCard({
  check,
  busy,
  onOverride,
  onDismiss,
}: {
  check: StockCheck;
  busy: boolean;
  onOverride: () => void;
  onDismiss: () => void;
}) {
  const warnings = check.issues.filter((i) => !i.blocking);
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 print:hidden">
      <div className="flex items-start gap-2.5">
        <PackageX size={16} className="mt-0.5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-amber-900">
            Not pushed — Point B is short on {check.blocking.length} line
            {check.blocking.length === 1 ? "" : "s"}
          </div>
          <ul className="mt-2 space-y-1 text-sm text-amber-800">
            {check.blocking.map((issue) => (
              <li key={issue.part} className="font-mono text-xs">
                {describeStockIssue(issue)}
              </li>
            ))}
          </ul>
          {warnings.length > 0 ? (
            <div className="mt-2 text-xs text-amber-700">
              {warnings.length} line{warnings.length === 1 ? "" : "s"} couldn&apos;t be
              checked against Point B ({warnings.map((w) => w.part).join(", ")}).
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOverride}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              Push anyway
            </button>
            <button
              type="button"
              onClick={onDismiss}
              disabled={busy}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-100 disabled:opacity-50"
            >
              Leave it
            </button>
            <span className="text-xs text-amber-600">
              Stock read {new Date(check.checkedAt).toLocaleTimeString()}. The sweep
              retries on its own once Point B receives.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

const SEVERITY_STYLE: Record<Divergence["severity"], string> = {
  error: "border-red-200 bg-red-50 text-red-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  info: "border-gray-200 bg-gray-50 text-gray-600",
};

type FishbowlCheckData = {
  so: { num: string; customerPO: string | null; status: string | null } | null;
  divergences: Divergence[];
  summary: string;
  stock: StockCheck | { error: string } | null;
};

/**
 * Where the Fishbowl SO and the marketplace order disagree.
 *
 * On demand rather than on load: each run costs a Fishbowl license seat (of
 * three) and a Synapse login, which is not a price worth paying every time
 * someone opens an order to read an address.
 */
function FishbowlCheckCard({ orderId, inFishbowl }: { orderId: string; inFishbowl: boolean }) {
  const [loading, setLoading] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [data, setData] = useState<FishbowlCheckData | null>(null);

  const run = async () => {
    setLoading(true);
    setCheckError(null);
    try {
      const res = await fetch(`/api/storefront-orders/${orderId}/fishbowl-check`, {
        headers: await authHeader(),
      });
      const json = await res.json();
      if (!res.ok) {
        setCheckError(json?.error ?? `Failed (${res.status})`);
        setData(null);
        return;
      }
      setData(json as FishbowlCheckData);
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  const stock = data?.stock ?? null;
  const stockIssues = stock && "issues" in stock ? stock.issues.filter((i) => i.blocking) : [];

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 print:hidden">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-semibold text-gray-800">
            <ShieldCheck size={15} className="text-gray-400" />
            Fishbowl check
          </div>
          <p className="mt-0.5 text-xs text-gray-500">
            Compares the Fishbowl SO against what the marketplace sent, and the order
            against Point B stock.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50"
        >
          {loading ? <Loader2 size={14} className="animate-spin" /> : null}
          {data ? "Re-check" : "Run check"}
        </button>
      </div>

      {!inFishbowl && !data ? (
        <p className="mt-3 text-xs text-gray-400">
          Not entered into Fishbowl yet — a check will only report stock.
        </p>
      ) : null}

      {checkError ? (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {checkError}
        </div>
      ) : null}

      {data ? (
        <div className="mt-4 space-y-3">
          <div className="text-xs text-gray-500">
            {data.so ? (
              <span>
                SO <span className="font-mono text-gray-700">{data.so.num}</span>
                {data.so.status ? ` · ${data.so.status}` : ""}
                {data.so.customerPO ? ` · PO ${data.so.customerPO}` : ""}
              </span>
            ) : (
              <span>No matching sales order in Fishbowl.</span>
            )}
          </div>

          {data.so && data.divergences.length === 0 ? (
            <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 size={14} /> Fishbowl matches the marketplace order.
            </div>
          ) : null}

          {data.divergences.map((d, i) => (
            <div
              key={`${d.code}-${i}`}
              className={`rounded-lg border px-3 py-2 text-xs ${SEVERITY_STYLE[d.severity]}`}
            >
              <div className="font-semibold">{d.field}</div>
              <div className="mt-1 font-mono">
                marketplace: {d.expected || "—"} · fishbowl: {d.actual || "—"}
              </div>
              <div className="mt-1 opacity-80">{d.detail}</div>
            </div>
          ))}

          {stock && "error" in stock ? (
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-500">
              Point B stock unavailable: {stock.error}
            </div>
          ) : stockIssues.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <div className="font-semibold">Point B is short</div>
              <ul className="mt-1 space-y-0.5 font-mono">
                {stockIssues.map((issue) => (
                  <li key={issue.part}>{describeStockIssue(issue)}</li>
                ))}
              </ul>
            </div>
          ) : stock ? (
            <div className="text-xs text-gray-400">
              Point B can fill every line it counts ({stock.verified} checked).
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
