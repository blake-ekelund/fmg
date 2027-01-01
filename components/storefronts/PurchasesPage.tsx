"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  CircleDot,
  ListFilter,
  Loader2,
  Receipt,
  RefreshCw,
  Search,
  Users,
  Workflow,
  X,
} from "lucide-react";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import PageMeta from "@/components/PageMeta";
import TickBox from "@/components/ui/TickBox";
import CancelOrdersDialog from "./CancelOrdersDialog";
import {
  ErrorBar,
  Pager,
  SkeletonRows,
  TableMessage,
  listPageCls,
} from "@/components/listPage";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  fulfillmentState,
  isImportedOrder,
  orderRef,
  orderSource,
  ORDER_SOURCE_LABELS,
  type FulfillmentKey,
  type OrderSourceKey,
  type StorefrontOrder,
} from "@/lib/storefrontOrder";

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const PAGE_SIZE = 25;

type ViewKey = "orders" | "abandoned" | "archived";
const VIEWS: ViewKey[] = ["orders", "abandoned", "archived"];
const SOURCE_KEYS = Object.keys(ORDER_SOURCE_LABELS) as OrderSourceKey[];

/** What the Sync all button pulls from: each is /api/cron/<key>-order-sync. */
type SyncKey = "markettime" | "faire" | "prebook";
const SYNC_LABELS: Record<SyncKey, string> = {
  markettime: "MarketTime",
  faire: "Faire",
  prebook: "Prebooks",
};
const SYNC_KEYS = Object.keys(SYNC_LABELS) as SyncKey[];

const money0 = (n: number) =>
  n.toLocaleString(undefined, { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Fulfillment buckets offered in the Status filter. */
const STATE_TABS: { key: FulfillmentKey; label: string }[] = [
  { key: "needs-fishbowl", label: "Needs Fishbowl" },
  { key: "needs-tracking", label: "Needs tracking" },
  { key: "shipped", label: "Shipped" },
  { key: "cancelled", label: "Cancelled" },
];

const CHANNEL_OPTIONS = [
  { value: "d2c", label: "D2C" },
  { value: "wholesale", label: "Wholesale" },
];

/** Small glass button for the toolbar and the selection bar. */
const smallBtn = { height: "2rem", padding: "0 0.7rem", fontSize: "0.75rem" } as const;

/** Format a ship date (date-only `scheduled_ship_date` or a `shipped_at`
 *  timestamp) as M/D/YY from its leading YYYY-MM-DD — no Date() parsing, so no
 *  timezone day-shift (shipped_at is stored at noon UTC for exactly this). */
function fmtShipDate(value?: string | null): string {
  const m = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "—";
  return `${Number(m[2])}/${Number(m[3])}/${m[1].slice(2)}`;
}

/** Sortable table columns, in display order. */
type SortKey =
  | "order"
  | "placed"
  | "shipby"
  | "shipped"
  | "channel"
  | "buyer"
  | "items"
  | "total"
  | "status";

/**
 * No Payment column or filter. `payment_status` still drives real behaviour —
 * it's what separates an order from an abandoned checkout-start, and what the
 * estimate sweep reads before pushing an unpaid D2C row — but it says nothing
 * useful on this page: Faire and MarketTime both import as 'paid', so the
 * column read "paid" on essentially every row.
 */
const COLUMNS: { key: SortKey; label: string; align?: "right" }[] = [
  { key: "order", label: "Order" },
  { key: "placed", label: "Placed" },
  { key: "shipby", label: "Ship by" },
  { key: "shipped", label: "Shipped" },
  { key: "channel", label: "Channel" },
  { key: "buyer", label: "Buyer" },
  { key: "items", label: "Items", align: "right" },
  { key: "total", label: "Total", align: "right" },
  { key: "status", label: "Status" },
];

/** Date/number columns default to descending on first click; text ascending. */
const DESC_FIRST: SortKey[] = ["placed", "shipby", "shipped", "items", "total"];

/** Pipeline order, so sorting by Status groups the buckets logically. */
const STATUS_RANK: Record<string, number> = {
  "needs-fishbowl": 0,
  "needs-tracking": 1,
  shipped: 2,
  cancelled: 3,
};

/** The comparable value for a given order + column. */
function sortValue(o: StorefrontOrder, key: SortKey): string | number {
  switch (key) {
    case "order":
      return orderRef(o).toLowerCase();
    case "placed":
      return new Date(o.created_at).getTime() || 0;
    case "shipby":
      return o.scheduled_ship_date ? Date.parse(o.scheduled_ship_date) || 0 : 0;
    case "shipped":
      return o.shipped_at ? Date.parse(o.shipped_at) || 0 : 0;
    case "channel":
      return (o.channel ?? "").toLowerCase();
    case "buyer":
      return (o.business_name || o.contact_name || "").toLowerCase();
    case "items":
      return (o.items ?? []).reduce((s, l) => s + (l?.quantity ?? 0), 0);
    case "total":
      return Number(o.total ?? 0);
    case "status":
      return STATUS_RANK[fulfillmentState(o).key] ?? 9;
  }
}

/**
 * Purchases from both storefronts. Reads the wholesale project's `orders`
 * table, which doesn't exist until checkout ships — until then this is an
 * honest empty state that activates by itself once orders start landing.
 * Filtering + pagination are client-side (the API returns the latest 200,
 * which is plenty at current volume).
 */
export default function PurchasesPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [orders, setOrders] = useState<StorefrontOrder[]>([]);
  const [notReady, setNotReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters + page
  const [query, setQuery] = useState("");
  // Each filter holds every choice ticked; none ticked means "all".
  const [stateFilter, setStateFilter] = useState<FulfillmentKey[]>([]);
  const [channelFilter, setChannelFilter] = useState<string[]>([]);
  // ?source=prebook (the old /storefronts/prebookings link lands here) or the
  // retired ?view=prebookings both open on holiday prebooks.
  const [sourceFilter, setSourceFilter] = useState<OrderSourceKey[]>(() => {
    const s = params.get("source") as OrderSourceKey | null;
    if (s && SOURCE_KEYS.includes(s)) return [s];
    return params.get("view") === "prebookings" ? ["prebook"] : [];
  });
  const [sortKey, setSortKey] = useState<SortKey>("placed");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(0);
  /** Rows ticked for Archive / Restore / Cancel. */
  const [picked, setPicked] = useState<string[]>([]);
  /** The row ticked last, so Shift and a click picks everything in between. */
  const lastPick = useRef<string | null>(null);
  const [acting, setActing] = useState(false);
  const [actNote, setActNote] = useState<string | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const toggleSort = useCallback((key: SortKey) => {
    setSortKey((prevKey) => {
      setSortDir((prevDir) =>
        prevKey === key ? (prevDir === "asc" ? "desc" : "asc") : DESC_FIRST.includes(key) ? "desc" : "asc",
      );
      return key;
    });
    setPage(0);
  }, []);
  /** "orders" = completed business; "abandoned" = unpaid D2C checkout-starts
   *  (the abandoned-cart material — win-back targets, not real orders);
   *  "archived" = taken off the page, kept on file. A marketplace order comes
   *  back out of the archive on the next Sync if it's still open.
   *  Holiday prebooks are ordinary rows (source 'prebook', lib/prebookOrders.ts)
   *  under the Source filter. Kept in ?view= so links and the back button land
   *  on the right one. */
  const paramView = params.get("view") as ViewKey | null;
  const view: ViewKey = paramView && VIEWS.includes(paramView) ? paramView : "orders";

  function changeView(next: ViewKey) {
    const q = new URLSearchParams(params.toString());
    if (next === "orders") q.delete("view");
    else q.set("view", next);
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    setPage(0);
    setPicked([]);
  }

  const reload = useCallback(async () => {
    try {
      const res = await fetch(
        view === "orders"
          ? "/api/storefront-orders"
          : `/api/storefront-orders?view=${view}`,
        {
          headers: await authHeader(),
        },
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setNotReady(!!json.notReady);
      setOrders(json.orders as StorefrontOrder[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [view]);

  /** Archive, restore, cancel or undo-cancel the ticked orders. */
  const act = useCallback(
    async (action: "archive" | "unarchive" | "cancel" | "uncancel", reason?: string) => {
      setActing(true);
      setActError(null);
      setActNote(null);
      try {
        const res = await fetch("/api/storefront-orders", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ ids: picked, action, reason }),
        });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? `That didn't work (${res.status}). Try again.`);
        const done = { archive: "Archived", unarchive: "Restored", cancel: "Cancelled", uncancel: "Un-cancelled" }[action];
        const skipped = Array.isArray(json?.skipped) ? json.skipped.length : 0;
        setActNote(
          `${done} ${json.changed} order${json.changed === 1 ? "" : "s"}.${skipped ? ` ${skipped} skipped: ${json.skipped[0].why}` : ""}`,
        );
        setPicked([]);
        setCancelling(false);
        await reload();
      } catch (e) {
        setActError(e instanceof Error ? e.message : String(e));
      } finally {
        setActing(false);
      }
    },
    [picked, reload],
  );

  useEffect(() => {
    (async () => {
      setLoading(true);
      await reload();
      setLoading(false);
    })();
  }, [reload]);

  /**
   * Manual "Sync all": pull open orders from every source on demand instead of
   * waiting for the cron. The sync routes accept a signed-in user as well as the cron
   * Bearer, and both answer with the same envelope ({ checked, imported[],
   * failed[], note? }), so one handler covers them.
   *
   * Import only: a sync writes `orders` rows and never touches Fishbowl. It
   * pulls whatever the marketplace still calls open, so clicking twice is
   * harmless — the unique index on (source, external_ref) makes a re-run a
   * no-op for anything already here.
   */
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  /** One source's sync: what to say about it, and whether the list changed. */
  const syncOne = useCallback(async (which: SyncKey): Promise<{ note: string; changed: boolean }> => {
    const label = SYNC_LABELS[which];
    try {
      const res = await fetch(`/api/cron/${which}-order-sync`, {
        headers: await authHeader(),
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? `Failed (${res.status})`);

      const imported = Array.isArray(json?.imported) ? json.imported.length : 0;
      const failed = Array.isArray(json?.failed) ? json.failed.length : 0;
      const checked = typeof json?.checked === "number" ? json.checked : null;
      const restored = typeof json?.restored === "number" ? json.restored : 0;
      // A route that is switched off answers with a note and no orders — say
      // that, rather than reporting a cheerful "nothing new".
      if (json?.note && imported === 0) return { note: `${label}: ${json.note}`, changed: false };
      const parts = [imported === 0 ? "nothing new" : `${imported} new order${imported === 1 ? "" : "s"}`];
      // Restored = still open on the marketplace, so pulled back out of the
      // archive. Worth saying: the row reappears without being re-imported.
      if (restored > 0) parts.push(`${restored} restored from archive`);
      if (checked !== null) parts.push(which === "prebook" ? `${checked} open` : `${checked} open on ${label}`);
      if (failed > 0) parts.push(`${failed} failed to import, check the logs`);
      return { note: `${label}: ${parts.join(", ")}`, changed: imported > 0 || restored > 0 };
    } catch (e) {
      return { note: `${label}: ${e instanceof Error ? e.message : String(e)}`, changed: false };
    }
  }, []);

  /** Sync all: every source at once. One that fails says so and the others still finish. */
  const syncAll = useCallback(async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const results = await Promise.all(SYNC_KEYS.map((k) => syncOne(k)));
      setSyncNote(results.map((r) => r.note).join(" · "));
      if (results.some((r) => r.changed)) await reload();
    } finally {
      setSyncing(false);
    }
  }, [syncOne, reload]);

  // Everything matching search + source + channel (but NOT the state tab), so
  // the tab counts reflect the other active filters. Marketplace orders arrive
  // via their crons (faire-order-sync / markettime-order-sync) and via the Sync
  // buttons in the header, which call those same routes on demand.
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (channelFilter.length && !channelFilter.includes(o.channel ?? "")) return false;
      const src = orderSource(o);
      if (sourceFilter.length && !(src && sourceFilter.includes(src))) return false;
      if (q) {
        const hay = [orderRef(o), o.business_name, o.contact_name, o.email]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, query, channelFilter, sourceFilter]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: base.length };
    for (const o of base) {
      const k = fulfillmentState(o).key;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [base]);

  const filtered = useMemo(
    () =>
      stateFilter.length
        ? base.filter((o) => stateFilter.includes(fulfillmentState(o).key))
        : base,
    [base, stateFilter]
  );

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const va = sortValue(a, sortKey);
      const vb = sortValue(b, sortKey);
      const cmp =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = sorted.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE
  );
  const pagePicked = pageItems.filter((o) => picked.includes(o.id)).length;
  const pageState = pagePicked === 0 ? "none" : pagePicked === pageItems.length ? "all" : "some";
  /** The header box: pick the whole page, or clear it when it is all picked. */
  const togglePage = () =>
    setPicked((p) =>
      pageState === "all"
        ? p.filter((id) => !pageItems.some((o) => o.id === id))
        : [...new Set([...p, ...pageItems.map((o) => o.id)])],
    );
  /** One row; with Shift, every row between it and the one ticked before. */
  const toggleRow = (id: string, shift: boolean) => {
    const on = !picked.includes(id);
    const from = shift && lastPick.current ? pageItems.findIndex((o) => o.id === lastPick.current) : -1;
    const to = pageItems.findIndex((o) => o.id === id);
    const ids = from >= 0 && to >= 0 ? pageItems.slice(Math.min(from, to), Math.max(from, to) + 1).map((o) => o.id) : [id];
    setPicked((p) => (on ? [...new Set([...p, ...ids])] : p.filter((x) => !ids.includes(x))));
    lastPick.current = id;
  };
  // Sum of the orders the filters leave — the one roll-up worth a glance.
  const sortedTotal = sorted.reduce((s, o) => s + Number(o.total ?? 0), 0);

  const lead = (
    <div className="glass-seg shrink-0" role="group" aria-label="Which orders">
      {(
        [
          { key: "orders", label: "Orders" },
          { key: "abandoned", label: "Abandoned carts" },
          { key: "archived", label: "Archived" },
        ] as const
      ).map((o) => (
        <button key={o.key} type="button" aria-pressed={view === o.key} onClick={() => changeView(o.key)} className="glass-btn">
          {o.label}
        </button>
      ))}
    </div>
  );

  const filtersOn = stateFilter.length + sourceFilter.length + channelFilter.length;
  function clearFilters() {
    setQuery("");
    setStateFilter([]);
    setSourceFilter([]);
    setChannelFilter([]);
    setPage(0);
  }


  return (
    <div className={listPageCls}>
      <PageMeta
        title="Orders"
        description={
          view === "abandoned"
            ? "Checkouts started but never paid — abandoned carts, not real orders."
            : view === "archived"
              ? "Archived orders. Restore any of them; ones you archive stay here even if Faire or MarketTime still has them open."
              : "Orders from Sassy, NI, Faire, MarketTime, and holiday prebooks — D2C and wholesale."
        }
      />

      {error ? <ErrorBar message={error} onDismiss={() => setError(null)} /> : null}

        <>
          <div className="flex flex-wrap items-center gap-2">
            {lead}
            <div className="relative min-w-[200px] max-w-[360px] flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Search order #, buyer, email…"
                aria-label="Search order number, buyer or email"
                className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
              />
            </div>
            <MultiSelectFilter
              selected={stateFilter}
              onChange={(v) => {
                setStateFilter(v as FulfillmentKey[]);
                setPage(0);
              }}
              options={STATE_TABS.map((t) => ({ value: t.key, label: `${t.label} (${counts[t.key] ?? 0})` }))}
              icon={<CircleDot size={15} className="icon-dot shrink-0" />}
              placeholder="All statuses"
              searchPlaceholder="Type a status…"
              noun="statuses"
            />
            <MultiSelectFilter
              selected={sourceFilter}
              onChange={(v) => {
                setSourceFilter(v as OrderSourceKey[]);
                setPage(0);
              }}
              options={(["markettime", "faire", "prebook", "sassy", "ni"] as const).map((k) => ({ value: k, label: ORDER_SOURCE_LABELS[k] }))}
              icon={<ListFilter size={15} className="icon-lines shrink-0" />}
              placeholder="All sources"
              searchPlaceholder="Type a source…"
              noun="sources"
            />
            <MultiSelectFilter
              selected={channelFilter}
              onChange={(v) => {
                setChannelFilter(v);
                setPage(0);
              }}
              options={CHANNEL_OPTIONS}
              icon={<Users size={15} className="icon-people shrink-0" />}
              placeholder="All channels"
              searchPlaceholder="Type a channel…"
              noun="channels"
            />
            {filtersOn ? (
              <button type="button" onClick={clearFilters} className="sales-fade inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink">
                <X size={12} /> Clear filters
              </button>
            ) : null}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Link href="/storefronts/order-flow" className="glass-btn shrink-0">
                <Workflow size={15} /> Order flow
              </Link>
              <button
                type="button"
                onClick={() => void syncAll()}
                disabled={syncing}
                title="Pull in new MarketTime, Faire and prebook orders now"
                className="glass-btn shrink-0"
              >
                <RefreshCw size={14} className={syncing ? "animate-spin" : "icon-spin"} />
                {syncing ? "Syncing…" : "Sync all"}
              </button>
            </div>
          </div>

          {syncNote || actNote ? (
            <p className="sales-fade text-xs text-ink-muted">{[syncNote, actNote].filter(Boolean).join(" · ")}</p>
          ) : null}
          {actError && !cancelling ? <ErrorBar message={actError} onDismiss={() => setActError(null)} /> : null}

          {picked.length ? (
            <div className="glass-card sales-settle sticky top-2 z-20 flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
              <span className="font-medium text-ink">{picked.length} selected</span>
              {view === "archived" ? (
                <button type="button" disabled={acting} onClick={() => void act("unarchive")} className="glass-btn" style={smallBtn}>
                  Restore
                </button>
              ) : (
                <button type="button" disabled={acting} onClick={() => void act("archive")} className="glass-btn" style={smallBtn}>
                  Archive
                </button>
              )}
              {orders.some((o) => picked.includes(o.id) && o.status === "cancelled") ? (
                <button type="button" disabled={acting} onClick={() => void act("uncancel")} className="glass-btn" style={smallBtn}>
                  Undo cancel
                </button>
              ) : null}
              {orders.some((o) => picked.includes(o.id) && o.status !== "cancelled") ? (
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => {
                    setActError(null);
                    setCancelling(true);
                  }}
                  className="glass-btn text-red-700!"
                  style={smallBtn}
                >
                  Cancel…
                </button>
              ) : null}
              {acting ? <Loader2 size={14} className="animate-spin text-gray-400" /> : null}
              <button type="button" onClick={() => setPicked([])} className="ml-auto text-xs text-ink-muted hover:text-ink">
                Clear
              </button>
            </div>
          ) : null}
          {cancelling ? (
            <CancelOrdersDialog
              orders={orders.filter((o) => picked.includes(o.id) && o.status !== "cancelled")}
              busy={acting}
              error={actError}
              onConfirm={(reason) => void act("cancel", reason)}
              onClose={() => setCancelling(false)}
            />
          ) : null}

          <div className="glass-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="glass-table-head text-left text-[10px] uppercase tracking-wider text-ink-muted">
                  <th className={`w-10 px-3 py-2.5 ${loading || pageItems.length === 0 ? "" : "tick-cell"}`} onClick={loading || pageItems.length === 0 ? undefined : togglePage}>
                    <TickBox
                      label={pageState === "all" ? "Clear every order on this page" : "Select every order on this page"}
                      disabled={loading || pageItems.length === 0}
                      state={pageState}
                      onToggle={togglePage}
                    />
                  </th>
                  {COLUMNS.map((col) => {
                    const active = sortKey === col.key;
                    return (
                      <th key={col.key} className={`px-3 py-2.5 font-medium ${col.align === "right" ? "text-right" : ""}`}>
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          title={`Sort by ${col.label}`}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider ${
                            col.align === "right" ? "flex-row-reverse" : ""
                          } ${active ? "text-ink" : "hover:text-ink-secondary"}`}
                        >
                          {col.label}
                          {active ? (
                            sortDir === "asc" ? (
                              <ChevronUp size={11} />
                            ) : (
                              <ChevronDown size={11} />
                            )
                          ) : (
                            <ArrowUpDown size={11} className="opacity-30" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {loading ? (
                <SkeletonRows cols={COLUMNS.length + 1} />
              ) : notReady ? (
                <TableMessage cols={COLUMNS.length + 1} icon={<Receipt size={18} />} title="The orders table isn't set up yet">
                  Once it exists, purchases from both storefronts appear here automatically — order number, buyer, items,
                  totals and status.
                </TableMessage>
              ) : orders.length === 0 ? (
                <TableMessage
                  cols={COLUMNS.length + 1}
                  icon={<Receipt size={18} />}
                  title={
                    view === "abandoned" ? "No abandoned carts" : view === "archived" ? "Nothing archived" : "No orders yet"
                  }
                >
                  {view === "orders" ? "They show up here the moment the first one lands." : null}
                </TableMessage>
              ) : pageItems.length === 0 ? (
                <TableMessage cols={COLUMNS.length + 1} icon={<Search size={18} />} title="No orders match">
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="text-sm font-medium text-ink underline-offset-2 hover:underline"
                  >
                    Clear filters
                  </button>
                </TableMessage>
              ) : (
                // The key changes with the filters, sort and page, so a new
                // list arrives row by row instead of swapping in place.
                <tbody
                  key={[view, query, stateFilter.join(","), channelFilter.join(","), sourceFilter.join(","), sortKey, sortDir, safePage].join("|")}
                  className="glass-rows rows-settle"
                >
                  {pageItems.map((o) => {
                    const units = (o.items ?? []).reduce((s, l) => s + (l?.quantity ?? 0), 0);
                    const wholesale = o.channel === "wholesale";
                    const f = fulfillmentState(o);
                    return (
                      <tr
                        key={o.id}
                        onClick={() => router.push(`/storefronts/purchases/${o.id}`)}
                        className={`cursor-pointer transition-colors hover:bg-white/70 ${picked.includes(o.id) ? "bg-brand-50/70" : ""}`}
                      >
                        <td
                          className="tick-cell px-3 py-2.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRow(o.id, e.shiftKey);
                          }}
                        >
                          <TickBox
                            label={`Select ${orderRef(o)}`}
                            state={picked.includes(o.id) ? "all" : "none"}
                            onToggle={(shift) => toggleRow(o.id, shift)}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-ink">{orderRef(o)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted" title={new Date(o.created_at).toLocaleString()}>
                          {new Date(o.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" })}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{fmtShipDate(o.scheduled_ship_date)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-ink-muted">{fmtShipDate(o.shipped_at)}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={
                              wholesale
                                ? "inline-flex rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700"
                                : "inline-flex rounded-md bg-pink-50 px-2 py-0.5 text-[11px] font-medium text-pink-700"
                            }
                          >
                            {o.channel === "d2c" ? "D2C" : wholesale ? "Wholesale" : (o.channel ?? "—")}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-ink">{o.business_name || o.contact_name || "Guest"}</div>
                          {o.email ? <div className="text-ink-subtle">{o.email}</div> : null}
                          {/* Marketplace orders: which Fishbowl customer the
                              estimate will book under — or the no-match flag. */}
                          {isImportedOrder(o) ? (
                            o.fishbowl_customer ? (
                              <div className="text-[11px] text-emerald-700">→ {String(o.fishbowl_customer)}</div>
                            ) : (
                              <span className="mt-0.5 inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                                No customer match
                              </span>
                            )
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">
                          {units || (o.items?.length ?? 0) || "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-ink">
                          {o.total != null ? `$${Number(o.total).toFixed(2)}` : "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${f.badge}`}>{f.label}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              )}
            </table>
          </div>

          {!loading ? (
            <Pager
              page={safePage}
              pageCount={pageCount}
              total={sorted.length}
              pageSize={PAGE_SIZE}
              onPage={setPage}
              summary={sorted.length ? `${money0(sortedTotal)} total` : null}
            />
          ) : null}
        </>
    </div>
  );
}
