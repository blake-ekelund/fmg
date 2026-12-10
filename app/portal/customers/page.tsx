"use client";

import { TableSkeleton } from "@/components/Skeletons";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Calendar,
  Download,
  Filter,
  Tag,
  Loader2,
  Search,
  X,
} from "@/components/portal/icons";
import {
  portalGet,
  portalDownloadPost,
  portalHref,
  usd,
  shortDate,
  customerStatus,
  type PortalCustomer,
} from "@/components/portal/api";
import ChannelIcon from "@/components/portal/ChannelIcon";
import Pagination from "@/components/portal/Pagination";
import { properCase } from "@/lib/textCase";
import { useOpenBalances } from "@/components/portal/useOpenBalances";

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  at_risk: "At risk",
  churned: "Churned",
  none: "No orders",
};
const STATUS_CLASS: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700",
  at_risk: "bg-amber-50 text-amber-700",
  churned: "bg-rose-50 text-rose-700",
  none: "bg-gray-100 text-gray-500",
};

type StatusFilter = "all" | "active" | "at_risk" | "churned" | "none";
/** The real statuses, minus the synthetic "all" — the multi-select's options. */
type Health = Exclude<StatusFilter, "all">;

const STATUS_OPTIONS: { value: Health; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "at_risk", label: "At risk" },
  { value: "churned", label: "Churned" },
  { value: "none", label: "No orders" },
];

type SortKey =
  | "name"
  | "status"
  | "channel"
  | "state"
  | "last_order"
  | "sales_2024"
  | "sales_2025"
  | "sales_2026"
  | "balance";
type SortDir = "asc" | "desc";

/**
 * Full year vs year-to-date.
 *
 * Full-year is the honest annual total but compares a partial 2026 against a
 * complete 2025, which makes every account look like it's shrinking. YTD lines
 * each year up to the same calendar date, which is the comparison a rep needs
 * when deciding who's actually behind.
 */
type SalesMode = "full" | "ytd";

type Year = 2024 | 2025 | 2026;

/** Ranked worst-first, so sorting by status surfaces the accounts to chase. */
const STATUS_RANK: Record<string, number> = {
  churned: 0,
  at_risk: 1,
  active: 2,
  none: 3,
};

/** Sorts that read better high-to-low, so the first click does the useful thing. */
const DESC_FIRST = new Set<SortKey>([
  "status",
  "last_order",
  "sales_2024",
  "sales_2025",
  "sales_2026",
]);

function timeOf(iso: string | null): number {
  if (!iso) return -Infinity; // never-ordered sinks to the bottom either way
  const t = new Date(iso).getTime();
  return isNaN(t) ? -Infinity : t;
}

/** The figure for a year under the active mode. */
function salesFor(c: PortalCustomer, year: Year, mode: SalesMode): number {
  if (mode === "ytd") {
    const v = c[`ytd_${year}` as const];
    return v ?? 0;
  }
  return c[`sales_${year}` as const] ?? 0;
}

/**
 * Free-text match across name, id, city, state, and the account's ship-to
 * locations. Token-AND, so "lunds minnetonka" surfaces the Lunds account that
 * ships to Minnetonka even though the town is a per-order ship-to city, not the
 * account's bill-to city. `q` is assumed already trimmed + lower-cased.
 */
function matchesQuery(c: PortalCustomer, q: string): boolean {
  const hay =
    `${c.name} ${c.customerid} ${c.bill_to_city ?? ""} ${c.bill_to_state ?? ""} ${c.ship_locations ?? ""}`.toLowerCase();
  return q.split(/\s+/).every((t) => !t || hay.includes(t));
}

export default function PortalCustomers() {
  const [rows, setRows] = useState<PortalCustomer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);
  // The dashboard's top customers link here with ?q=<name>.
  const [search, setSearch] = useState(
    () => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("q") ?? ""),
  );
  // Multi-select account status. Empty set = all (keeps cleared and everything
  // as one state), so the desktop and mobile reads can't disagree.
  // The top bar's alerts link here with ?status=at_risk (or churned / none).
  const [statusSel, setStatusSel] = useState<Set<Health>>(() => {
    const from = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("status");
    return new Set(from && (["active", "at_risk", "churned", "none"] as string[]).includes(from) ? [from as Health] : []);
  });
  const [channel, setChannel] = useState<string>("all");
  const [sortKey, setSortKey] = useState<SortKey>("sales_2026");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [mode, setMode] = useState<SalesMode>("full");
  const [ytdThrough, setYtdThrough] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const router = useRouter();
  // What each customer owes FMG, from the A/R report (blank until one is posted).
  const balances = useOpenBalances();

  useEffect(() => {
    portalGet<{ customers: PortalCustomer[]; ytdThrough?: string }>(
      "/api/portal/customers",
    )
      .then((d) => {
        setRows(d.customers);
        setYtdThrough(d.ytdThrough ?? null);
      })
      .catch((e) => setError(e.message));
  }, []);

  /* Channels come from the rep's own book, not a fixed list — an agency that
     sells no salons shouldn't be offered a SALON/SPA filter that finds nothing. */
  const channels = useMemo(() => {
    if (!rows) return [];
    const set = new Set<string>();
    for (const r of rows) if (r.channel?.trim()) set.add(r.channel.trim());
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  /** Per-status counts for the dropdown — reflect search + channel, but ignore
      the status selection itself so the numbers hold steady while you toggle. */
  const statusCounts = useMemo(() => {
    const c: Record<StatusFilter, number> = {
      all: 0, active: 0, at_risk: 0, churned: 0, none: 0,
    };
    if (!rows) return c;
    const q = search.trim().toLowerCase();
    for (const r of rows) {
      if (channel !== "all" && (r.channel ?? "").trim() !== channel) continue;
      if (q && !matchesQuery(r, q)) continue;
      c.all++;
      c[customerStatus(r.last_order_date, r.has_open_order)]++;
    }
    return c;
  }, [rows, search, channel]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const q = search.trim().toLowerCase();

    const matched = rows.filter((r) => {
      if (q && !matchesQuery(r, q)) return false;
      if (channel !== "all" && (r.channel ?? "").trim() !== channel) return false;
      if (
        statusSel.size > 0 &&
        !statusSel.has(customerStatus(r.last_order_date, r.has_open_order))
      ) {
        return false;
      }
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...matched].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "status":
          cmp =
            STATUS_RANK[customerStatus(a.last_order_date, a.has_open_order)] -
            STATUS_RANK[customerStatus(b.last_order_date, b.has_open_order)];
          break;
        case "channel":
          cmp = (a.channel ?? "").localeCompare(b.channel ?? "");
          break;
        case "state":
          cmp = (a.bill_to_state ?? "").localeCompare(b.bill_to_state ?? "");
          break;
        case "last_order":
          cmp = timeOf(a.last_order_date) - timeOf(b.last_order_date);
          break;
        // Sort on whatever the column is currently showing, not the stored
        // full-year value — otherwise YTD mode sorts by invisible numbers.
        case "sales_2024":
          cmp = salesFor(a, 2024, mode) - salesFor(b, 2024, mode);
          break;
        case "sales_2025":
          cmp = salesFor(a, 2025, mode) - salesFor(b, 2025, mode);
          break;
        case "sales_2026":
          cmp = salesFor(a, 2026, mode) - salesFor(b, 2026, mode);
          break;
        case "balance":
          cmp =
            (balances.byCustomer.get(a.customerid)?.total ?? 0) -
            (balances.byCustomer.get(b.customerid)?.total ?? 0);
          break;
      }
      // Name breaks ties so equal values don't shuffle between renders.
      if (cmp === 0) return a.name.localeCompare(b.name);
      return cmp * dir;
    });
  }, [rows, search, statusSel, channel, sortKey, sortDir, mode, balances]);

  /* Client-side pagination over the filtered list. */
  useEffect(() => {
    setPage(0);
  }, [search, statusSel, channel, sortKey, sortDir, mode, pageSize]);
  const paged = useMemo(
    () => filtered.slice(page * pageSize, page * pageSize + pageSize),
    [filtered, page, pageSize],
  );

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(DESC_FIRST.has(key) ? "desc" : "asc");
    }
  }

  const filtersOn = statusSel.size > 0 || channel !== "all" || !!search.trim();

  /* Exports exactly what's on screen — same filters, same sales mode. The rows
     are POSTed to the server, which enriches them with contact + address and
     returns a branded FMG workbook (so exceljs stays off the client bundle). */
  async function handleExport() {
    setExporting(true);
    setExportErr(null);
    try {
      const parts: string[] = [];
      if (statusSel.size) parts.push([...statusSel].map((s) => STATUS_LABEL[s]).join("/"));
      if (channel !== "all") parts.push(channel);
      if (search.trim()) parts.push(`“${search.trim()}”`);
      const note = parts.length ? `Filtered: ${parts.join(", ")}` : "";
      await portalDownloadPost(
        "/api/portal/customers/export",
        { rows: filtered, mode, note },
        `FMG_customers_${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
    } catch (e) {
      setExportErr(e instanceof Error ? e.message : "Export failed.");
    } finally {
      setExporting(false);
    }
  }

  if (error) {
    return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>;
  }

  return (
    <div className="space-y-5">
      {/* Header — title left, Export pinned top-right */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Customers</h1>
          <p className="mt-1 text-sm text-gray-500">
            {rows ? `${rows.length.toLocaleString()} accounts in your book of business` : "Loading…"}
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting || filtered.length === 0}
          title="Download the filtered list as a branded Excel file (with contact info)"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {exporting ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          Export
        </button>
      </div>

      {exportErr && <p className="text-xs text-red-600">{exportErr}</p>}

      {/* Toolbar — search on the left, filters on the right */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, ID, city, or state…"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-9 text-sm focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/10"
          />
          {!rows ? (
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

        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
          <StatusMultiSelect
            selected={statusSel}
            counts={statusCounts}
            onChange={setStatusSel}
          />

          {channels.length > 0 && (
            <span className="portal-select relative inline-flex">
            <Tag size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              aria-label="Filter by channel"
              className="rounded-lg border border-gray-200 bg-white py-1.5 pl-7 pr-7 text-xs font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-gray-900/10"
            >
              <option value="all">All channels</option>
              {channels.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            </span>
          )}

          {/* Full year vs YTD — changes what every sales column reports */}
          <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white p-0.5 text-xs">
            <Calendar size={13} className="ml-1.5 mr-1 text-gray-400" />
            <button
              onClick={() => setMode("full")}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                mode === "full"
                  ? "bg-gray-900 text-white"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              Full year
            </button>
            <button
              onClick={() => setMode("ytd")}
              title={
                ytdThrough
                  ? `Jan 1 – ${ytdThrough} of each year`
                  : "Same window each year"
              }
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                mode === "ytd"
                  ? "bg-gray-900 text-white"
                  : "text-gray-600 hover:text-gray-900"
              }`}
            >
              YTD
            </button>
          </div>

          {filtersOn && (
            <button
              onClick={() => {
                setSearch("");
                setStatusSel(new Set());
                setChannel("all");
              }}
              className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
            >
              <X size={12} />
              <span className="underline underline-offset-2">Clear</span>
            </button>
          )}
        </div>
      </div>


      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500">
              <Th label="Customer" sortKey="name" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
              <Th label="Status" sortKey="status" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
              <Th label="Channel" sortKey="channel" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
              <Th label="Location" sortKey="state" activeKey={sortKey} dir={sortDir} onSort={toggleSort} />
              <Th label="Last order" sortKey="last_order" activeKey={sortKey} dir={sortDir} onSort={toggleSort} align="right" />
              <Th label="2024" sortKey="sales_2024" activeKey={sortKey} dir={sortDir} onSort={toggleSort} align="right" />
              <Th label="2025" sortKey="sales_2025" activeKey={sortKey} dir={sortDir} onSort={toggleSort} align="right" />
              <Th label="2026" sortKey="sales_2026" activeKey={sortKey} dir={sortDir} onSort={toggleSort} align="right" />
              <Th label="Open balance" sortKey="balance" activeKey={sortKey} dir={sortDir} onSort={toggleSort} align="right" />
            </tr>
          </thead>
          {!rows ? (
            <TableSkeleton cols={9} />
          ) : (
            // Re-keyed when a filter changes, so the rows rise in again
            // (.portal-filter-in) and the change is seen.
            <tbody key={`${[...statusSel].sort().join(",")}|${channel}|${mode}`} className="portal-filter-in divide-y divide-gray-50">
              {rows && filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-gray-400">
                    No customers match.
                  </td>
                </tr>
              )}
              {paged.map((c) => {
                const status = customerStatus(c.last_order_date, c.has_open_order);
                return (
                  <tr
                    key={c.customerid}
                    onClick={() => router.push(portalHref(`/portal/customers/${encodeURIComponent(c.customerid)}`))}
                    className="cursor-pointer transition hover:bg-gray-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{properCase(c.name)}</div>
                      <div className="text-xs text-gray-400">{c.customerid}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      {/* Why they read as active despite an old last order. */}
                      {c.has_open_order && (
                        <div className="mt-0.5 text-[11px] text-gray-400">
                          Order in progress
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {c.channel ? (
                        <span className="inline-flex items-center gap-1.5">
                          <ChannelIcon channel={c.channel} size={15} className="text-gray-400" />
                          <span className="truncate">{c.channel}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {c.bill_to_city ? (
                        <>
                          <div className="text-gray-700">{properCase(c.bill_to_city)}</div>
                          {c.bill_to_state && (
                            <div className="text-xs text-gray-400">{c.bill_to_state}</div>
                          )}
                        </>
                      ) : (
                        c.bill_to_state ?? "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-600">
                      <div>{shortDate(c.last_order_date)}</div>
                      <div className="text-xs text-gray-400">{usd(c.last_order_amount)}</div>
                    </td>
                    <td className="px-4 py-3 text-right text-gray-500">
                      {usd(salesFor(c, 2024, mode))}
                    </td>
                    <td className="px-4 py-3 text-right text-gray-500">
                      {usd(salesFor(c, 2025, mode))}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900">
                      {usd(salesFor(c, 2026, mode))}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(() => {
                        const b = balances.byCustomer.get(c.customerid);
                        if (!b) return <span className="text-gray-300">—</span>;
                        return (
                          <>
                            <div className="font-medium text-gray-900">{usd(b.total)}</div>
                            {b.pastDue > 0 && (
                              <div className={`text-[11px] ${b.d90_plus > 0 ? "text-red-700" : "text-amber-700"}`}>
                                {usd(b.pastDue)} past due
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          )}
        </table>
      </div>

      {rows && filtered.length > 0 && (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          onPage={setPage}
          onPageSize={setPageSize}
        />
      )}

    </div>
  );
}

/**
 * Multi-select account-status filter. Empty selection means "all".
 *
 * Replaces the pill row: a rep often wants two statuses at once ("at risk plus
 * churned — who do I need to win back"), which single-select chips can't express
 * and five pills don't fit neatly beside the other controls.
 */
function StatusMultiSelect({
  selected,
  counts,
  onChange,
}: {
  selected: Set<Health>;
  counts: Record<StatusFilter, number>;
  onChange: (next: Set<Health>) => void;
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

  function toggle(v: Health) {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  }

  const label =
    selected.size === 0
      ? "All statuses"
      : selected.size === 1
        ? STATUS_LABEL[[...selected][0]]
        : `${selected.size} statuses`;
  const shown =
    selected.size === 0
      ? counts.all
      : STATUS_OPTIONS.reduce(
          (s, o) => (selected.has(o.value) ? s + counts[o.value] : s),
          0,
        );

  return (
    <div ref={ref} className="relative">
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
        <Filter size={13} className={selected.size > 0 ? "text-gray-900" : "text-gray-400"} />
        <span>{label}</span>
        <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-gray-500">
          {shown}
        </span>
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
            <span className={selected.size === 0 ? "font-medium text-gray-900" : "text-gray-600"}>
              All statuses
            </span>
            <span className="ml-auto tabular-nums text-gray-400">{counts.all}</span>
          </button>
          <div className="border-t border-gray-100">
            {STATUS_OPTIONS.map((o) => {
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
                  <span className={`rounded px-1.5 py-0.5 ${STATUS_CLASS[o.value]}`}>
                    {o.label}
                  </span>
                  <span className="ml-auto tabular-nums text-gray-400">
                    {counts[o.value]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Th({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey;
  dir: SortDir;
  onSort: (k: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = activeKey === sortKey;
  return (
    <th
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={`group cursor-pointer select-none px-4 py-3 font-medium transition hover:text-gray-800 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      <span
        className={`inline-flex items-center gap-0.5 ${
          align === "right" ? "justify-end" : ""
        }`}
      >
        {label}
        {active ? (
          dir === "asc" ? (
            <ChevronUp size={12} className="text-gray-700" />
          ) : (
            <ChevronDown size={12} className="text-gray-700" />
          )
        ) : (
          <ChevronsUpDown
            size={12}
            className="text-gray-300 opacity-0 transition-opacity group-hover:opacity-100"
          />
        )}
      </span>
    </th>
  );
}

