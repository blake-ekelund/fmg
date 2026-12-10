"use client";

import { TableSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Search,
  Truck,
  X,
} from "@/components/portal/icons";
import {
  portalGet,
  portalDownload,
  usd,
  shortDate,
  type OrderStage,
  type PortalOrder,
} from "@/components/portal/api";
import { downloadInvoice, downloadInvoicesTogether, SAVE_TOGETHER_MAX } from "@/components/portal/invoiceDownload";
import { renderInvoiceHtml } from "@/lib/invoiceHtml";
import type { InvoiceModel } from "@/lib/invoice";
import Pagination from "@/components/portal/Pagination";
import { properCase } from "@/lib/textCase";

/**
 * Order history for the rep's own accounts.
 *
 * Exists so a rep can answer "where's my order?" on the spot instead of
 * relaying it to the office. Search covers order number, the customer's PO,
 * and the ship-to name — the three things a customer actually quotes down the
 * phone.
 */

/* Tone by stage, not raw Fishbowl status: the portal shows estimates, issued and
   in-progress orders all as one "Open" state, so their colour matches too. */
const STAGE_TONE: Record<OrderStage, string> = {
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
function badgeLabel(stage: OrderStage, status: string | null): string {
  if (stage === "open" || stage === "estimate") return "Open";
  return status ?? (stage === "completed" ? "Completed" : "Cancelled");
}

/** What the shown date actually is, from whichever timestamp is set. */
function dateLabel(o: Pick<PortalOrder, "datecompleted" | "dateissued" | "datecreated">): string {
  if (o.datecompleted) return "Completed";
  if (o.dateissued) return "Issued";
  if (o.datecreated) return "Created";
  return "";
}

/** The three portal stages a rep filters on ("estimate" is folded into "open"). */
type StageValue = "open" | "completed" | "cancelled";

/* "Open" leads because it's the reason a customer calls. Cancelled is last —
   nobody browses void orders, they look one up. */
const STAGE_OPTIONS: { value: StageValue; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

const STAGE_LABEL: Record<StageValue, string> = {
  open: "Open",
  completed: "Completed",
  cancelled: "Cancelled",
};

type StageCounts = Record<StageValue, number>;

export default function PortalOrders() {
  /* Deep link: /portal/orders?order=<num> (the assistant links orders this way)
     lands here, filters the list to that order, and auto-opens its drawer. ?q=
     just prefills the search box. Read off the URL rather than useSearchParams()
     to avoid forcing a Suspense boundary — matches the portal layout's pattern. */
  const deepLink =
    typeof window === "undefined"
      ? { order: null as string | null, q: null as string | null }
      : (() => {
          const p = new URLSearchParams(window.location.search);
          return { order: p.get("order"), q: p.get("q") };
        })();

  const [orders, setOrders] = useState<PortalOrder[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(deepLink.order ?? deepLink.q ?? "");
  // Multi-select stage. Empty set = all — stage filtering happens client-side
  // over the fetched page, so toggling it never costs a round trip and the
  // counts stay put while you pick.
  const [stageSel, setStageSel] = useState<Set<StageValue>>(() => new Set());
  const [counts, setCounts] = useState<StageCounts | null>(null);
  const [searching, setSearching] = useState(false);
  // The order whose invoice is open, by order number (so it survives a re-fetch).
  const [openNum, setOpenNum] = useState<string | null>(null);
  // Orders ticked for "Save together", by order number. Kept across pages,
  // searches and filters, so a rep can gather invoices from several views.
  const [picked, setPicked] = useState<Map<string, PortalOrder>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The last box ticked or unticked, and whether Shift was down on this click:
  // Shift + click does the same to every order between the two.
  const lastPick = useRef<string | null>(null);
  const shiftDown = useRef(false);
  function togglePick(o: PortalOrder, list: PortalOrder[]) {
    if (!o.num) return;
    setSaveError(null);
    const turnOn = !picked.has(o.num);
    const from = shiftDown.current && lastPick.current ? list.findIndex((x) => x.num === lastPick.current) : -1;
    const to = list.findIndex((x) => x.num === o.num);
    const range = from >= 0 && to >= 0 ? list.slice(Math.min(from, to), Math.max(from, to) + 1) : [o];
    setPicked((m) => {
      const next = new Map(m);
      for (const x of range) {
        if (turnOn) next.set(x.num!, x);
        else next.delete(x.num!);
      }
      return next;
    });
    lastPick.current = o.num;
  }
  async function saveTogether() {
    const list = [...picked.values()];
    if (list.length > SAVE_TOGETHER_MAX) {
      setSaveError(`That's ${list.length} invoices. Save ${SAVE_TOGETHER_MAX} or fewer at a time: untick some and try again.`);
      return;
    }
    setSaving(true);
    setSaveError(await downloadInvoicesTogether(list.map((o) => ({ num: o.num!, total: o.totalprice ?? 0 }))));
    setSaving(false);
  }
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  /* Search runs server-side so a rep can find an order from any year, not just
     whatever the recent page happened to load. */
  const reqId = useRef(0);
  const load = useCallback(async (q: string) => {
    const mine = ++reqId.current;
    setSearching(true);
    try {
      const path = q.trim()
        ? `/api/portal/orders?q=${encodeURIComponent(q.trim())}`
        : "/api/portal/orders";
      const d = await portalGet<{
        orders: PortalOrder[];
        truncated: boolean;
        counts: StageCounts;
      }>(path);
      // Ignore results from a query the user has already typed past.
      if (mine !== reqId.current) return;
      setOrders(d.orders);
      setTruncated(d.truncated);
      setCounts(d.counts ?? null);
      setError(null);
    } catch (e) {
      if (mine !== reqId.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (mine === reqId.current) setSearching(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(search), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [search, load]);

  /* Once the deep-linked order arrives in the list, open its drawer — one shot,
     so the rep can freely close it afterwards. */
  const openedDeepLink = useRef(false);
  useEffect(() => {
    if (openedDeepLink.current || !deepLink.order || !orders) return;
    const match = orders.find((o) => o.num === deepLink.order);
    if (match) {
      setOpenNum(match.num);
      openedDeepLink.current = true;
    }
  }, [orders, deepLink.order]);

  /* Stage filtering is client-side over the fetched page. */
  const visible = useMemo(() => {
    if (!orders) return orders;
    if (stageSel.size === 0) return orders;
    return orders.filter((o) => stageSel.has(o.stage as StageValue));
  }, [orders, stageSel]);

  /* What Previous / Next walk in the invoice viewer: every order in the
     current view that has an order number, across all its pages. */
  const walkable = useMemo(() => (visible ?? []).filter((o) => !!o.num), [visible]);
  const openIndex = openNum ? walkable.findIndex((o) => o.num === openNum) : -1;

  /* Client-side pagination over the fetched, filtered rows. */
  useEffect(() => {
    setPage(0);
  }, [search, stageSel, pageSize]);
  const paged = useMemo(
    () => (visible ? visible.slice(page * pageSize, page * pageSize + pageSize) : visible),
    [visible, page, pageSize],
  );

  /** The orders on this page that have an invoice to save. */
  const pageNums = useMemo(() => (paged ?? []).filter((o) => !!o.num), [paged]);

  /* Export the current view (same search + stage filters) to a two-sheet
     Excel workbook — Orders summary and Line Items — built server-side. */
  async function handleExport() {
    setExporting(true);
    setExportError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("q", search.trim());
      if (stageSel.size) qs.set("stage", [...stageSel].join(","));
      const s = qs.toString();
      await portalDownload(
        `/api/portal/orders/export${s ? `?${s}` : ""}`,
        `orders_${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
    } catch (e) {
      setExportError(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header — title left, Export pinned top-right (matches Customers) */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
            Orders
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Order history for your accounts — search by order number, PO, or
            ship-to name.
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting || !visible?.length}
          title="Export the current view to Excel"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {exporting ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Download size={13} />
          )}
          Export
        </button>
      </div>

      {/* Toolbar — search on the left, the stage filter to its right */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Order #, PO, customer, or city…"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-9 text-sm focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/10"
          />
          {searching ? (
            <Loader2
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-gray-400"
            />
          ) : search ? (
            <button
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>

        <StageMultiSelect
          selected={stageSel}
          counts={counts}
          onChange={setStageSel}
        />
      </div>

      {exportError && (
        <p className="text-xs text-red-600">{exportError}</p>
      )}

      {/* Save together: shows once an order is ticked */}
      {picked.size > 0 && (
        <div className="portal-filter-in">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-gray-200 bg-white px-4 py-3">
            <div className="text-sm text-gray-700">
              <span className="font-semibold text-gray-900">
                {picked.size} invoice{picked.size === 1 ? "" : "s"} selected
              </span>
              <span className="text-gray-500">
                {" · "}
                {usd([...picked.values()].reduce((s, o) => s + (o.totalprice ?? 0), 0))} in all
              </span>
              <span className="ml-3 hidden text-xs text-gray-400 sm:inline">Tip: hold Shift and click to select a run</span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={() => {
                  setPicked(new Map());
                  setSaveError(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
              >
                <X size={12} />
                <span className="underline underline-offset-2">Clear</span>
              </button>
              <button
                onClick={saveTogether}
                disabled={saving}
                title="One document: a summary page that adds them up, then each invoice on its own page"
                className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-700 disabled:cursor-wait disabled:opacity-60"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                Save together
              </button>
            </div>
            {saveError && <p className="w-full text-xs text-red-600">{saveError}</p>}
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500">
              <th className="w-10 py-3 pl-4">
                <input
                  type="checkbox"
                  aria-label="Select every order on this page"
                  title="Select every order on this page"
                  className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-[var(--color-brand-700)]"
                  checked={pageNums.length > 0 && pageNums.every((o) => picked.has(o.num!))}
                  onChange={(e) => {
                    setSaveError(null);
                    setPicked((m) => {
                      const next = new Map(m);
                      for (const o of pageNums) {
                        if (e.target.checked) next.set(o.num!, o);
                        else next.delete(o.num!);
                      }
                      return next;
                    });
                  }}
                />
              </th>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Ship to</th>
              <th className="px-4 py-3 text-right">Date</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right sr-only">Invoice</th>
            </tr>
          </thead>
          {!visible ? (
            <TableSkeleton cols={8} />
          ) : (
            <tbody key={[...stageSel].sort().join(",")} className="portal-filter-in divide-y divide-gray-50">
              {visible && visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-gray-400">
                    {search
                      ? `No orders match “${search.trim()}”.`
                      : stageSel.size > 0
                        ? "No orders in that filter."
                        : "No orders yet."}
                  </td>
                </tr>
              )}
              {paged?.map((o) => (
                <tr
                  key={`${o.id}-${o.num}`}
                  onClick={() => o.num && setOpenNum(o.num)}
                  title={o.num ? "Open the invoice" : undefined}
                  className={`transition hover:bg-gray-50 ${o.num ? "cursor-pointer" : ""} ${o.num && picked.has(o.num) ? "bg-brand-50/70" : ""}`}
                >
                  {/* Its own click target: ticking a row never opens the invoice. */}
                  <td className="w-10 select-none py-3 pl-4" onClick={(e) => e.stopPropagation()}>
                    {o.num && (
                      <input
                        type="checkbox"
                        aria-label={`Select order ${o.num}`}
                        title="Hold Shift and click another box to select everything in between"
                        className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-[var(--color-brand-700)]"
                        checked={picked.has(o.num)}
                        onClick={(e) => {
                          shiftDown.current = e.shiftKey;
                        }}
                        onChange={() => togglePick(o, walkable)}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{o.num ?? "—"}</div>
                    {o.customerpo && (
                      <div className="text-xs text-gray-400">PO {o.customerpo}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {o.customer_name ? properCase(o.customer_name) : o.customerid ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_TONE[o.stage]}`}
                      >
                        {badgeLabel(o.stage, o.status)}
                      </span>
                      {o.tracking.some((t) => t.shipped) && (
                        <Truck
                          size={14}
                          className="shrink-0 text-gray-400"
                          aria-label="Shipped — tracking available"
                        />
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {o.shiptocity || o.shiptostate
                      ? [properCase(o.shiptocity), o.shiptostate].filter(Boolean).join(", ")
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-600">
                    <div>{shortDate(o.effective_date)}</div>
                    <div className="text-xs text-gray-400">
                      {dateLabel(o)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-gray-900">
                    {usd(o.totalprice)}
                  </td>
                  <td className="px-2 py-3 text-right">
                    {o.num && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          downloadInvoice(o.num!);
                        }}
                        title="Download invoice"
                        aria-label={`Download invoice for order ${o.num}`}
                        className="rounded-md p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-800"
                      >
                        <Download size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>

      {visible && visible.length > 0 && (
        <div className="space-y-1.5">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={visible.length}
            onPage={setPage}
            onPageSize={setPageSize}
          />
          {truncated && (
            <p className="text-center text-xs text-gray-400">
              Only the first {visible.length.toLocaleString()} match — narrow your
              search to see more.
            </p>
          )}
        </div>
      )}

      {openIndex >= 0 && (
        <InvoiceViewer
          orders={walkable}
          index={openIndex}
          onIndex={(i) => setOpenNum(walkable[i]?.num ?? null)}
          onClose={() => setOpenNum(null)}
        />
      )}
    </div>
  );
}

/**
 * Multi-select stage filter. Empty selection means "all".
 *
 * A dropdown rather than a pill row: it sits neatly to the right of the search
 * bar and lets a rep combine stages ("open plus completed") in one control.
 */
function StageMultiSelect({
  selected,
  counts,
  onChange,
}: {
  selected: Set<StageValue>;
  counts: StageCounts | null;
  onChange: (next: Set<StageValue>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(v: StageValue) {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  }

  const allCount = counts ? counts.open + counts.completed + counts.cancelled : null;
  const label =
    selected.size === 0
      ? "All orders"
      : selected.size === 1
        ? STAGE_LABEL[[...selected][0]]
        : `${selected.size} stages`;
  const shown =
    counts == null
      ? null
      : selected.size === 0
        ? allCount
        : STAGE_OPTIONS.reduce(
            (s, o) => (selected.has(o.value) ? s + counts[o.value] : s),
            0,
          );

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-medium transition ${
          selected.size > 0
            ? "border-gray-900 text-gray-900"
            : "border-gray-200 text-gray-600 hover:border-gray-300"
        }`}
      >
        <Truck size={13} className={selected.size > 0 ? "text-gray-900" : "text-gray-400"} />
        <span>{label}</span>
        {shown !== null && (
          <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-gray-500">
            {shown}
          </span>
        )}
        <ChevronDown
          size={13}
          className={`text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="absolute right-0 z-30 mt-1 w-48 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
          <button
            type="button"
            onClick={() => onChange(new Set())}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-gray-50"
          >
            <span className="flex h-4 w-4 items-center justify-center">
              {selected.size === 0 && <Check size={13} className="text-gray-900" />}
            </span>
            <span
              className={selected.size === 0 ? "font-medium text-gray-900" : "text-gray-600"}
            >
              All orders
            </span>
            {allCount !== null && (
              <span className="ml-auto tabular-nums text-gray-400">{allCount}</span>
            )}
          </button>
          <div className="border-t border-gray-100">
            {STAGE_OPTIONS.map((o) => {
              const on = selected.has(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => toggle(o.value)}
                  aria-pressed={on}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-gray-50"
                >
                  <span className="flex h-4 w-4 items-center justify-center">
                    {on && <Check size={13} className="text-gray-900" />}
                  </span>
                  <span className="text-gray-700">{o.label}</span>
                  {counts && (
                    <span className="ml-auto tabular-nums text-gray-400">
                      {counts[o.value]}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The invoice for one order, full size, with Previous / Next to walk the list
 * the rep is looking at (same search and stage filter, across its pages).
 *
 * Clicking a row opens this directly: the invoice is the thing a rep comes
 * for. Status and tracking, which the invoice doesn't carry, sit in a strip
 * above it. Left / right arrows move between orders; Escape closes.
 */
function InvoiceViewer({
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
