"use client";

import { TableSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SHIFT_SELECT_HINT, setMany, useShiftSelect } from "@/lib/useShiftSelect";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, CheckCircle2, ChevronLeft, ChevronRight, FileSpreadsheet, Loader2, RefreshCw, Search } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { faireReceived, type FairePayment } from "@/lib/fairePayouts";
import type { FaireJournalEntry } from "@/lib/faireJournal";
import { downloadFaireJournalXlsx } from "@/lib/faireJournalXlsx";
import { authHeader, money, shortDate } from "@/components/accounting/amazonSettlementParts";

/* Faire customer payments — one row per order Faire paid (Faire pays each
   order on its own). Select payments, make a deposit sheet for them, and tick
   them "Entered in QBO" once they're in QuickBooks. Data:
   /api/accounting/faire-payouts (synced hourly from the Faire API; Refresh
   pulls the latest now). */

const API = "/api/accounting/faire-payouts";
const PAGE_SIZE = 25;
const paymentHref = (order: string) => `/accounting/faire-payouts/${encodeURIComponent(order)}`;
const JE_LIST = "/accounting/faire-payouts/journal-entries";
const jeHref = (id: string) => `${JE_LIST}/${id}`;

/** Everything Faire nets out of a payment (= net − what it paid in). */
const faireCosts = (p: FairePayment) => p.net - faireReceived(p.columns);

export default function FairePayoutsPage() {
  const router = useRouter();
  const [payments, setPayments] = useState<FairePayment[]>([]);
  const [ready, setReady] = useState(true);
  const [ticksReady, setTicksReady] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"open" | "all">("open");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { headers: await authHeader(), cache: "no-store" });
      const j = (await res.json()) as {
        ready?: boolean;
        ticksReady?: boolean;
        payments?: FairePayment[];
        lastSyncedAt?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(j.error ?? "Couldn't load the payments. Reload the page to try again.");
      setReady(j.ready !== false);
      setTicksReady(j.ticksReady !== false);
      setPayments(j.payments ?? []);
      setLastSyncedAt(j.lastSyncedAt ?? null);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "Couldn't load the payments. Reload the page to try again."]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    setErrors([]);
    try {
      const res = await fetch(`${API}?refresh=1`, { method: "POST", headers: await authHeader() });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't refresh from Faire. Try again in a minute.");
      await load();
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "Couldn't refresh from Faire. Try again in a minute."]);
    } finally {
      setRefreshing(false);
    }
  };

  /** One deposit sheet for the selected payments: saves it, downloads its .xlsx, and opens it. */
  const createJournalEntry = async () => {
    const orders = [...selected];
    setCreating(true);
    setErrors([]);
    try {
      const res = await fetch("/api/accounting/faire-journal-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ orders }),
      });
      const j = (await res.json().catch(() => ({}))) as { entry?: FaireJournalEntry; error?: string };
      if (!res.ok || !j.entry) throw new Error(j.error ?? "Couldn't create the deposit. Try again.");
      downloadFaireJournalXlsx(j.entry);
      router.push(jeHref(j.entry.id));
    } catch (e) {
      setErrors([e instanceof Error ? e.message : "Couldn't create the deposit. Try again."]);
      setCreating(false);
    }
  };

  /** Tick / untick "Entered in QBO"; updates the rows at once and rolls back on failure. */
  const setInQbo = async (orders: string[], entered: boolean) => {
    if (!orders.length) return;
    const before = payments;
    setPayments((list) =>
      list.map((p) =>
        orders.includes(p.displayId) ? { ...p, qboEnteredAt: entered ? new Date().toISOString() : null, qboEnteredBy: entered ? "You" : null } : p,
      ),
    );
    setSaving(true);
    setErrors([]);
    try {
      const res = await fetch(API, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ orders, entered }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that. Try again.");
      setSelected(new Set());
    } catch (e) {
      setPayments(before);
      setErrors([e instanceof Error ? e.message : "Couldn't save that. Try again."]);
    } finally {
      setSaving(false);
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments.filter(
      (p) =>
        (view === "all" || !p.qboEnteredAt) &&
        (!q || p.retailer.toLowerCase().includes(q) || p.displayId.toLowerCase().includes(q) || p.payoutDate.includes(q)),
    );
  }, [payments, view, query]);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = shown.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const selectedPayments = payments.filter((p) => selected.has(p.displayId));
  const openCount = payments.filter((p) => !p.qboEnteredAt).length;
  const allVisibleSelected = visible.length > 0 && visible.every((p) => selected.has(p.displayId));

  // Shift + click does the same to every row between the last box and this one.
  const { noteClick, rangeFor } = useShiftSelect();
  const toggle = (order: string) => {
    const ids = rangeFor(order, visible.map((p) => p.displayId));
    setSelected((s) => setMany(s, ids, !s.has(order)));
  };

  const btn =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium bg-white ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none";

  return (
    <div className="px-4 md:px-8 py-6 md:py-8 max-w-[1400px] mx-auto space-y-4">
      <PageMeta
        title="Faire Payouts"
        description="Every customer payment Faire has paid, one per order — select payments, make a deposit sheet, and mark them entered in QuickBooks."
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-gray-100 p-0.5 text-sm">
          {(["open", "all"] as const).map((v) => (
            <button
              key={v}
              onClick={() => {
                setView(v);
                setPage(0);
              }}
              className={`rounded-md px-3 py-1 font-medium ${view === v ? "bg-white shadow-sm text-gray-900" : "text-gray-600 hover:text-gray-900"}`}
            >
              {v === "open" ? `Not in QBO (${openCount})` : `All (${payments.length})`}
            </button>
          ))}
        </div>
        <label className="relative mr-auto">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search customer or order"
            aria-label="Search customer or order"
            className="w-64 rounded-lg bg-white py-1.5 pl-8 pr-3 text-sm ring-1 ring-gray-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#0b2a4a]/40"
          />
        </label>
        <span className="text-xs text-gray-500">
          {lastSyncedAt ? `Synced from Faire ${new Date(lastSyncedAt).toLocaleString()}` : "Not synced from Faire yet"}
        </span>
        <Link href={JE_LIST} className={btn}>
          <BookOpen size={14} /> Deposits
        </Link>
        <button onClick={() => void refresh()} disabled={refreshing || !ready} className={btn} title="Pull the latest paid orders from Faire">
          {refreshing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh from Faire
        </button>
      </div>

      {!ready && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Faire Payouts needs a database update first — run <span className="font-mono">supabase db push</span> (migration
          20261111010000). The first sync then pulls about 13 months of Faire payments.
        </div>
      )}
      {ready && !ticksReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Payments can be viewed, but ticking them or making deposits needs a database update first — run{" "}
          <span className="font-mono">supabase db push</span> (migration 20261206020000). Ticks already made carry over.
        </div>
      )}

      {errors.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 space-y-1">
          {errors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}

      {selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 rounded-xl bg-[#0b2a4a] px-4 py-2.5 text-sm text-white shadow-lg">
          <span className="font-medium">
            {selected.size} payment{selected.size === 1 ? "" : "s"} selected · net $
            {money(selectedPayments.reduce((s, p) => s + Math.round(p.net * 100), 0) / 100)}
          </span>
          <button
            onClick={() => void createJournalEntry()}
            disabled={creating || !ticksReady || selectedPayments.some((p) => p.journalEntry)}
            title={
              selectedPayments.some((p) => p.journalEntry)
                ? "Some selected payments are already in a deposit"
                : "Save one deposit for these payments — the payments to receive and the deposit lines — and download it (.xlsx)"
            }
            className="inline-flex items-center gap-1.5 rounded-md bg-yellow-300 px-3 py-1 font-medium text-[#0b2a4a] hover:bg-yellow-200 disabled:opacity-50"
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />} Create deposit (.xlsx)
          </button>
          <button
            onClick={() => void setInQbo([...selected], true)}
            disabled={saving || !ticksReady}
            className="inline-flex items-center gap-1.5 rounded-md bg-green-500 px-3 py-1 font-medium text-white hover:bg-green-600 disabled:opacity-60"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Mark entered in QBO
          </button>
          {selectedPayments.some((p) => p.qboEnteredAt) && (
            <button onClick={() => void setInQbo([...selected], false)} disabled={saving} className="text-white/80 underline hover:text-white">
              Mark not entered
            </button>
          )}
          <button onClick={() => setSelected(new Set())} className="ml-auto text-white/70 hover:text-white">
            Clear
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-300 bg-white">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="bg-[#0b2a4a] text-white">
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  className="h-4 w-4 accent-yellow-300"
                  checked={allVisibleSelected}
                  onChange={() =>
                    setSelected((s) => {
                      const next = new Set(s);
                      for (const p of visible) {
                        if (allVisibleSelected) next.delete(p.displayId);
                        else next.add(p.displayId);
                      }
                      return next;
                    })
                  }
                />
              </th>
              {["Paid", "Customer", "Units", "Sales", "Shipping Reimb.", "Received", "Faire Costs", "Net Payment", "QuickBooks"].map((h, i) => (
                <th key={h} className={`px-3 py-2 font-semibold whitespace-nowrap ${i >= 2 && i <= 7 ? "text-right" : "text-left"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {loading ? (
            <TableSkeleton cols={10} />
          ) : (
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-10 text-center text-sm text-gray-500">
                    {!ready
                      ? "Waiting for the database update."
                      : payments.length === 0
                        ? "No payments yet — click Refresh from Faire."
                        : query.trim()
                          ? "No payments match that search."
                          : "Every payment is entered in QBO."}
                  </td>
                </tr>
              ) : (
                visible.map((p, idx) => (
                  <tr
                    key={p.displayId}
                    className={`border-t border-gray-200 cursor-pointer hover:bg-yellow-50 ${selected.has(p.displayId) ? "bg-yellow-50" : idx % 2 ? "bg-gray-50/60" : ""}`}
                    onClick={() => router.push(paymentHref(p.displayId))}
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.retailer}, order ${p.displayId}`}
                        className="h-4 w-4 accent-[#0b2a4a]"
                        checked={selected.has(p.displayId)}
                        title={SHIFT_SELECT_HINT}
                        onClick={noteClick}
                        onChange={() => toggle(p.displayId)}
                      />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-gray-700">{shortDate(p.payoutDate)}</td>
                    <td className="px-3 py-2 font-medium">
                      <Link href={paymentHref(p.displayId)} onClick={(e) => e.stopPropagation()} className="text-[#0b2a4a] hover:underline">
                        {p.retailer}
                      </Link>
                      <div className="font-mono text-xs font-normal text-gray-500">{p.displayId}</div>
                    </td>
                    <td className="px-3 py-2 text-right">{p.units.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">$ {money(p.columns.grossSales)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700">$ {money(p.columns.shippingReimbursed)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap font-medium">$ {money(faireReceived(p.columns))}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap text-gray-700">$ {money(faireCosts(p))}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">$ {money(p.net)}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-xs" onClick={(e) => e.stopPropagation()}>
                      {p.journalEntry && (
                        <Link href={jeHref(p.journalEntry.id)} className="mr-2 font-mono text-[11px] text-[#0b2a4a] hover:underline">
                          {p.journalEntry.number}
                        </Link>
                      )}
                      {p.qboEnteredAt ? (
                        <button
                          onClick={() => void setInQbo([p.displayId], false)}
                          title={`Entered by ${p.qboEnteredBy ?? "someone"} on ${shortDate(p.qboEnteredAt.slice(0, 10))} — click to undo`}
                          className="inline-flex items-center gap-1 font-medium text-green-700 hover:underline"
                        >
                          <CheckCircle2 size={12} /> Entered in QBO
                        </button>
                      ) : (
                        <button
                          onClick={() => void setInQbo([p.displayId], true)}
                          disabled={!ready || !ticksReady}
                          className="rounded-md bg-gray-100 px-2 py-0.5 font-medium text-gray-700 ring-1 ring-gray-200 hover:bg-gray-200 disabled:opacity-50"
                        >
                          Mark entered
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          )}
        </table>
      </div>

      {!loading && shown.length > 0 && (
        <div className="flex items-center justify-end gap-2 text-sm text-gray-600">
          <span className="mr-auto">
            Showing {safePage * PAGE_SIZE + 1}–{Math.min(shown.length, (safePage + 1) * PAGE_SIZE)} of {shown.length} payment
            {shown.length === 1 ? "" : "s"}
          </span>
          {shown.length > PAGE_SIZE && (
            <>
              <button onClick={() => setPage(safePage - 1)} disabled={safePage === 0} className={btn} aria-label="Previous page">
                <ChevronLeft size={14} />
              </button>
              <button onClick={() => setPage(safePage + 1)} disabled={safePage >= pageCount - 1} className={btn} aria-label="Next page">
                <ChevronRight size={14} />
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
