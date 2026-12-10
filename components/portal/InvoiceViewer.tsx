"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Truck, X } from "@/components/portal/icons";
import { portalGet, shortDate, type OrderStage, type PortalOrder } from "@/components/portal/api";
import { downloadInvoice } from "@/components/portal/invoiceDownload";
import { renderInvoiceHtml } from "@/lib/invoiceHtml";
import type { InvoiceModel } from "@/lib/invoice";
import { properCase } from "@/lib/textCase";

/* Tone by stage, not raw Fishbowl status: the portal shows estimates, issued and
   in-progress orders all as one "Open" state, so their colour matches too. */
export const STAGE_TONE: Record<OrderStage, string> = {
  estimate: "bg-blue-50 text-blue-700",
  open: "bg-blue-50 text-blue-700",
  completed: "bg-emerald-50 text-emerald-700",
  cancelled: "bg-rose-50 text-rose-700",
};

/**
 * The badge text. Anything still live reads "Open" (the whole point — a rep
 * doesn't need "Issued" vs "In Progress" vs "Estimate"); finished and dead
 * orders keep their real Fishbowl status ("Fulfilled", "Void") because that
 * distinction is still useful.
 */
export function badgeLabel(stage: OrderStage, status: string | null): string {
  if (stage === "open" || stage === "estimate") return "Open";
  return status ?? (stage === "completed" ? "Completed" : "Cancelled");
}

/** What the shown date actually is, from whichever timestamp is set. */
export function dateLabel(o: Pick<PortalOrder, "datecompleted" | "dateissued" | "datecreated">): string {
  if (o.datecompleted) return "Completed";
  if (o.dateissued) return "Issued";
  if (o.datecreated) return "Created";
  return "";
}

/** The three portal stages a rep filters on ("estimate" is folded into "open"). */
/**
 * The invoice for one order, full size, with Previous / Next to walk the list
 * the rep is looking at (same search and stage filter, across its pages).
 *
 * Clicking a row opens this directly: the invoice is the thing a rep comes
 * for. Status and tracking, which the invoice doesn't carry, sit in a strip
 * above it. Left / right arrows move between orders; Escape closes.
 */
export default function InvoiceViewer({
  orders,
  index,
  onIndex,
  onClose,
}: {
  orders: PortalOrder[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const order = orders[index];
  const num = order?.num ?? null;
  // Invoices already fetched this visit, so going back and forth is instant.
  const cache = useRef(new Map<string, string>());
  const [state, setState] = useState<{ num: string; html?: string; error?: string } | null>(null);

  useEffect(() => {
    if (!num) return;
    const hit = cache.current.get(num);
    if (hit) {
      setState({ num, html: hit });
      return;
    }
    let cancelled = false;
    setState({ num });
    portalGet<{ invoice: InvoiceModel }>(`/api/portal/orders/invoice?num=${encodeURIComponent(num)}`)
      .then(({ invoice }) => {
        const html = renderInvoiceHtml(invoice, { autoPrint: false });
        cache.current.set(num, html);
        if (!cancelled) setState({ num, html });
      })
      .catch((e) => {
        if (!cancelled) setState({ num, error: e instanceof Error ? e.message : "Something went wrong." });
      });
    return () => {
      cancelled = true;
    };
  }, [num]);

  const hasPrev = index > 0;
  const hasNext = index < orders.length - 1;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && hasPrev) onIndex(index - 1);
      else if (e.key === "ArrowRight" && hasNext) onIndex(index + 1);
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, onIndex, index, hasPrev, hasNext]);

  if (!order) return null;
  const current = state && state.num === num ? state : null;
  const NAV =
    "inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/30 p-0 sm:p-6" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-[76rem] flex-col overflow-hidden bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Invoice for order ${order.num}`}
      >
        {/* Which order, and the way through the list */}
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="text-base font-semibold text-gray-900">Order {order.num}</div>
            <div className="truncate text-xs text-gray-500">
              {order.customer_name ? properCase(order.customer_name) : order.customerid}
              {order.customerpo ? ` · PO ${order.customerpo}` : ""}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => onIndex(index - 1)} disabled={!hasPrev} className={NAV} title="Previous order (left arrow)">
              <ChevronLeft size={14} />
              Previous
            </button>
            <span className="px-1 text-xs tabular-nums text-gray-500">
              {(index + 1).toLocaleString()} of {orders.length.toLocaleString()}
            </span>
            <button onClick={() => onIndex(index + 1)} disabled={!hasNext} className={NAV} title="Next order (right arrow)">
              Next
              <ChevronRight size={14} />
            </button>
          </div>
          <button
            onClick={() => downloadInvoice(order.num!)}
            title="Open the invoice in its own window to print or save as PDF"
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-700"
          >
            <Download size={14} />
            Download
          </button>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Where it is: the invoice itself doesn't say */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-gray-100 bg-gray-50 px-4 py-2 text-xs text-gray-600 sm:px-5">
          <span className={`rounded-full px-2 py-0.5 font-medium ${STAGE_TONE[order.stage]}`}>{badgeLabel(order.stage, order.status)}</span>
          <span>
            {dateLabel(order)} {shortDate(order.effective_date)}
          </span>
          {order.tracking.length === 0 ? (
            <span className="text-gray-400">No tracking number yet</span>
          ) : (
            order.tracking.map((t, i) => (
              <span key={`${t.trackingNum}-${i}`} className="inline-flex items-center gap-1">
                <Truck size={13} className="text-gray-400" />
                {t.carrier ? `${t.carrier} ` : ""}
                {t.url ? (
                  <a href={t.url} target="_blank" rel="noreferrer" className="font-mono text-brand-700 hover:underline">
                    {t.trackingNum}
                  </a>
                ) : (
                  <span className="font-mono text-gray-900">{t.trackingNum}</span>
                )}
              </span>
            ))
          )}
        </div>

        {/* The invoice */}
        <div className="min-h-0 flex-1 bg-gray-100">
          {current?.error ? (
            <p className="p-8 text-center text-sm text-red-700">
              The invoice for order {order.num} couldn&apos;t be loaded: {current.error} Try Next or Previous, or close and open it again.
            </p>
          ) : !current?.html ? (
            <p className="p-8 text-center text-sm text-gray-500">Loading invoice…</p>
          ) : (
            <iframe
              key={num}
              title={`Invoice ${order.num}`}
              srcDoc={current.html}
              sandbox="allow-scripts allow-modals"
              className="portal-invoice-in h-full w-full border-0 bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
}
