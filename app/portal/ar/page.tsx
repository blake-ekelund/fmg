"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { TableSkeleton } from "@/components/Skeletons";
import { portalGet, portalHref, usd } from "@/components/portal/api";
import { Calendar, Filter, Search, X } from "@/components/portal/icons";
import { AR_BUCKETS, pastDue, sumBuckets, type ArBuckets } from "@/lib/arAging";

/* What the rep's own customers owe FMG, by how overdue it is. From the A/R
   report accounting uploads from QuickBooks, so it is as fresh as that upload:
   the date is shown. Customers with nothing owed are left out. */

type Row = ArBuckets & { name: string; customerid: string };
type View = "all" | "pastdue" | "over90";
type SortKey = "name" | keyof ArBuckets;

const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "All balances" },
  { id: "pastdue", label: "Past due" },
  { id: "over90", label: "Over 90 days" },
];

const amt = (n: number) => (n ? usd(n) : "—");
const longDate = (ymd: string) =>
  new Date(`${ymd.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
const proper = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-/&(.@])([a-z])/g, (_, a, b) => a + b.toUpperCase()) : s);

export default function PortalArPage() {
  const [data, setData] = useState<{ asOf: string | null; rows: Row[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("all");
  // No column picked = most overdue money first: what a rep can act on.
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const sortBy = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }));
  const arrow = (key: SortKey) => (sort?.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : "");

  useEffect(() => {
    portalGet<{ asOf: string | null; rows: Row[] }>("/api/portal/ar")
      .then(setData)
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Couldn't load balances. Refresh the page to try again.");
        setData({ asOf: null, rows: [] });
      });
  }, []);

  const rows = useMemo(() => data?.rows ?? [], [data]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (q && !r.name.toLowerCase().includes(q)) return false;
        if (view === "pastdue") return pastDue(r) > 0;
        if (view === "over90") return r.d90_plus > 0;
        return true;
      })
      .sort((a, b) =>
        !sort
          ? pastDue(b) - pastDue(a) || b.total - a.total
          : sort.key === "name"
            ? sort.dir * a.name.localeCompare(b.name)
            : sort.dir * (a[sort.key] - b[sort.key]) || a.name.localeCompare(b.name),
      );
  }, [rows, search, view, sort]);
  const totals = useMemo(() => sumBuckets(shown), [shown]);
  const all = useMemo(() => sumBuckets(rows), [rows]);
  const allPastDue = pastDue(all);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Open Balances</h1>
        <p className="mt-1 text-sm text-gray-500">
          What your customers owe FMG and how overdue it is. Past-due balances can hold up commission.
        </p>
      </div>

      {data?.asOf && rows.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white px-5 py-4">
          <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
            <div>
              <div className="text-xs font-medium text-gray-500">Past due</div>
              <div className="text-2xl font-semibold text-gray-900">{usd(allPastDue)}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Over 90 days</div>
              <div className="text-2xl font-semibold text-gray-900">{usd(all.d90_plus)}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Total owed</div>
              <div className="text-2xl font-semibold text-gray-900">{usd(all.total)}</div>
            </div>
            <div className="ml-auto inline-flex items-center gap-1.5 text-xs text-gray-500">
              <Calendar size={13} />
              As of {longDate(data.asOf)}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-md">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Customer…"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-9 text-sm focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/10"
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Filter size={14} className="text-gray-400" />
          {VIEWS.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                view === v.id ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="min-w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500">
              <th className="px-4 py-3">
                <button onClick={() => sortBy("name")} title="Sort by customer" className={`hover:text-gray-900 ${sort?.key === "name" ? "text-gray-900" : ""}`}>
                  Customer{arrow("name")}
                </button>
              </th>
              {AR_BUCKETS.map((b) => (
                <th key={b.key} className="px-4 py-3 text-right">
                  <button onClick={() => sortBy(b.key)} title={`Sort by ${b.label}`} className={`hover:text-gray-900 ${sort?.key === b.key ? "text-gray-900" : ""}`}>
                    {b.label}
                    {arrow(b.key)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          {!data ? (
            <TableSkeleton cols={7} />
          ) : (
            <tbody key={`${view}|${sort?.key ?? ""}|${sort?.dir ?? ""}`} className="portal-filter-in divide-y divide-gray-50">
              {!shown.length && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-gray-400">
                    {!data.asOf
                      ? "Balances aren't available yet. FMG accounting hasn't posted an A/R report."
                      : rows.length
                        ? "No customers match. Clear the search or pick All balances."
                        : "None of your customers owe anything. Nothing is holding up commission."}
                  </td>
                </tr>
              )}
              {shown.map((r) => (
                <tr key={r.customerid} className="transition hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <Link
                      href={portalHref(`/portal/customers/${encodeURIComponent(r.customerid)}`)}
                      className="font-medium text-gray-900 underline-offset-2 hover:underline"
                    >
                      {proper(r.name)}
                    </Link>
                  </td>
                  {AR_BUCKETS.map((b) => (
                    <td
                      key={b.key}
                      className={`px-4 py-3 text-right ${
                        b.key === "total"
                          ? "font-semibold text-gray-900"
                          : b.key === "d90_plus" && r[b.key] > 0
                            ? "font-medium text-red-700"
                            : r[b.key] < 0
                              ? "text-emerald-700"
                              : "text-gray-700"
                      }`}
                    >
                      {amt(r[b.key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}
          {!!shown.length && (
            <tfoot>
              <tr className="border-t border-gray-200 font-semibold text-gray-900">
                <td className="px-4 py-3">Total</td>
                {AR_BUCKETS.map((b) => (
                  <td key={b.key} className="px-4 py-3 text-right">
                    {amt(totals[b.key])}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {data && rows.length > 0 && (
        <p className="text-xs text-gray-500">
          Showing {shown.length} of {rows.length} customers with a balance. Current means billed and not yet due.
        </p>
      )}
    </div>
  );
}
