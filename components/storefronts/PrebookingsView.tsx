"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Gift, Loader2, Plus, Search } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import AddPrebookingModal from "./AddPrebookingModal";
import {
  Pager,
  SearchBox,
  SkeletonRows,
  TableHead,
  TableMessage,
  primaryBtnCls,
  selectCls,
} from "@/components/listPage";
import {
  aggregateTotals,
  estimatedTotal,
  money,
  prebookInvoiceLines,
  PREBOOK_STATUSES,
  statusMeta,
  type PrebookRequest,
  type PrebookStatus,
} from "@/lib/storefrontPrebooking";

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const PAGE_SIZE = 25;

/**
 * Holiday prebook requests (holiday_prebook_requests via
 * /api/storefront-prebookings). Loaded by the Orders page itself so the view
 * switch can badge the New ones; this hook owns fetch + status updates.
 */
export function usePrebookings() {
  const [rows, setRows] = useState<PrebookRequest[]>([]);
  /** UPC by holiday SKU — internal detail appended to line descriptions. */
  const [upcs, setUpcs] = useState<Record<string, string>>({});
  const [notReady, setNotReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/storefront-prebookings", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Couldn't load prebookings (${res.status}). Refresh to try again.`);
        return;
      }
      setError(null);
      setNotReady(!!json.notReady);
      setRows(json.prebookings as PrebookRequest[]);
      setUpcs((json.upcs as Record<string, string>) ?? {});
    } catch {
      setError("Couldn't load prebookings — check your connection and refresh.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { rows, setRows, upcs, notReady, setNotReady, loading, error, setError };
}

export type PrebookingsState = ReturnType<typeof usePrebookings>;

function StoreBadge({ store }: { store: string }) {
  const ni = store === "ni";
  return (
    <span
      className={clsx(
        "inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium",
        ni ? "bg-emerald-50 text-emerald-700" : "bg-pink-50 text-pink-700",
      )}
    >
      {ni ? "NI" : "Sassy"}
    </span>
  );
}

const COLS = [
  { label: "", className: "w-6 pr-0" },
  { label: "Business" },
  { label: "Contact" },
  { label: "Requested" },
  { label: "Store" },
  { label: "Est. total", className: "text-right" },
  { label: "Status" },
];

/**
 * The Prebookings view of the Orders page — what each buyer reserved for the
 * holidays and how to reach them. Same layout as every list page: toolbar,
 * table (click a row for the line items), footer roll-up of case packs.
 */
export default function PrebookingsView({ state, lead }: { state: PrebookingsState; lead: React.ReactNode }) {
  const { rows, setRows, upcs, notReady, setNotReady, loading, setError } = state;

  const [query, setQuery] = useState("");
  const [storeFilter, setStoreFilter] = useState<"all" | "sassy" | "ni">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | PrebookStatus>("all");
  const [page, setPage] = useState(0);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function updateStatus(id: string, status: PrebookStatus) {
    const prev = rows;
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, status } : r)));
    setSavingId(id);
    try {
      const res = await fetch(`/api/storefront-prebookings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j?.error ?? "Couldn't update that prebooking's status. Try again.");
        setRows(prev); // roll back
      }
    } catch {
      setError("Couldn't update that prebooking — check your connection and try again.");
      setRows(prev);
    } finally {
      setSavingId(null);
    }
  }

  // Search + store (not status), so the status counts reflect the other filters.
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (storeFilter !== "all" && (r.store ?? "") !== storeFilter) return false;
      if (q) {
        const hay = [r.business_name, r.contact_name, r.email, r.phone].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, query, storeFilter]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: base.length };
    for (const r of base) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [base]);

  const filtered = useMemo(
    () => (statusFilter === "all" ? base : base.filter((r) => r.status === statusFilter)),
    [base, statusFilter],
  );

  const totals = useMemo(() => aggregateTotals(filtered), [filtered]);
  // Gift sets sell as case packs of 4 — show both so nobody misreads
  // "6 GS case packs" as six individual sets.
  const summary = [
    `${totals.cases} HC case packs`,
    `${totals.giftSets} GS case packs (${totals.giftSetUnits} sets)`,
    `${totals.lipPacks} lip packs`,
    `${totals.hcDisplays + totals.lipDisplays} displays`,
    `est. ${money(totals.estimated)}`,
  ].join(" · ");

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {lead}
        <SearchBox
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(0);
          }}
          placeholder="Search buyer, email, phone…"
        />
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as typeof statusFilter);
            setPage(0);
          }}
          className={selectCls}
          aria-label="Status"
        >
          <option value="all">All statuses ({counts.all ?? 0})</option>
          {PREBOOK_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label} ({counts[s.key] ?? 0})
            </option>
          ))}
        </select>
        <select
          value={storeFilter}
          onChange={(e) => {
            setStoreFilter(e.target.value as typeof storeFilter);
            setPage(0);
          }}
          className={selectCls}
          aria-label="Store"
        >
          <option value="all">Both stores</option>
          <option value="sassy">Sassy</option>
          <option value="ni">NI</option>
        </select>
        <div className="ml-auto shrink-0">
          <button type="button" onClick={() => setShowAdd(true)} className={primaryBtnCls}>
            <Plus size={14} /> Add prebooking
          </button>
        </div>
      </div>

      <AddPrebookingModal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onCreated={(row) => {
          setRows((rs) => [row, ...rs]);
          setNotReady(false);
          setShowAdd(false);
        }}
      />

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-xs">
          <TableHead cols={COLS} />
          {loading ? (
            <SkeletonRows cols={COLS.length} />
          ) : notReady ? (
            <TableMessage cols={COLS.length} icon={<Gift size={18} />} title="No prebook table yet">
              The <span className="font-mono text-xs">holiday_prebook_requests</span> table isn&apos;t set up yet. Once it
              exists, requests appear here automatically.
            </TableMessage>
          ) : rows.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<Gift size={18} />} title="No prebook requests yet">
              They show up here the moment a buyer reserves holiday product, or use{" "}
              <span className="font-medium text-gray-700">Add prebooking</span> for one taken by phone or email.
            </TableMessage>
          ) : pageItems.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<Search size={18} />} title="No prebookings match">
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("all");
                  setStoreFilter("all");
                  setPage(0);
                }}
                className="text-sm font-medium text-gray-900 underline-offset-2 hover:underline"
              >
                Show all prebookings
              </button>
            </TableMessage>
          ) : (
            <tbody>
              {pageItems.map((r, idx) => {
                const open = expanded.has(r.id);
                const last = idx === pageItems.length - 1;
                const invoice = prebookInvoiceLines(r);
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => toggleExpand(r.id)}
                      className={clsx(
                        "cursor-pointer transition-colors hover:bg-gray-50",
                        open && "bg-gray-50",
                        (!last || open) && "border-b border-gray-50",
                      )}
                    >
                      <td className="py-2.5 pl-3 pr-0 text-gray-300">
                        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-gray-900">{r.business_name || "—"}</td>
                      <td className="max-w-[240px] px-3 py-2.5">
                        <div className="truncate text-gray-700">{r.contact_name || "—"}</div>
                        <div className="truncate text-[11px] text-gray-400">
                          {r.email ? (
                            <a
                              href={`mailto:${r.email}`}
                              onClick={(e) => e.stopPropagation()}
                              className="hover:text-gray-900 hover:underline"
                            >
                              {r.email}
                            </a>
                          ) : null}
                          {r.email && r.phone ? " · " : null}
                          {r.phone}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-gray-500">
                        {new Date(r.created_at).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                      <td className="px-3 py-2.5">
                        <StoreBadge store={r.store} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-gray-900">
                        {money(estimatedTotal(r))}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            value={r.status}
                            onChange={(e) => updateStatus(r.id, e.target.value as PrebookStatus)}
                            disabled={savingId === r.id}
                            aria-label="Status"
                            className={`cursor-pointer rounded-md border-0 py-1 pl-2 pr-6 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-gray-300 disabled:opacity-50 ${statusMeta(r.status).badge}`}
                          >
                            {PREBOOK_STATUSES.map((s) => (
                              <option key={s.key} value={s.key} className="bg-white text-gray-700">
                                {s.label}
                              </option>
                            ))}
                          </select>
                          {savingId === r.id ? <Loader2 size={12} className="animate-spin text-gray-400" /> : null}
                        </div>
                      </td>
                    </tr>

                    {open ? (
                      <tr className={clsx("bg-gray-50/60", !last && "border-b border-gray-100")}>
                        <td />
                        <td colSpan={COLS.length - 1} className="px-3 pb-4 pt-1">
                          {invoice.length === 0 ? (
                            <span className="text-[11px] text-gray-400">No items on this request.</span>
                          ) : (
                            <div className="max-w-2xl rounded-lg border border-gray-200 bg-white px-3 py-2">
                              <table className="w-full text-[11px]">
                                <thead>
                                  <tr className="text-left text-[10px] uppercase tracking-wider text-gray-400">
                                    <th className="py-1 pr-3 font-medium">Product #</th>
                                    <th className="py-1 pr-3 font-medium">Item</th>
                                    <th className="px-3 py-1 text-right font-medium">Qty</th>
                                    <th className="px-3 py-1 text-right font-medium">Unit</th>
                                    <th className="py-1 pl-3 text-right font-medium">Amount</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {invoice.map((l, i) => (
                                    <tr key={i} className="border-t border-gray-100">
                                      <td className="whitespace-nowrap py-1.5 pr-3 font-mono text-[10px] text-gray-500">{l.sku}</td>
                                      <td className="py-1.5 pr-3 text-gray-700">
                                        {l.description}
                                        {upcs[l.sku] ? <span className="text-gray-400"> · UPC {upcs[l.sku]}</span> : null}
                                      </td>
                                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-600">{l.qty}</td>
                                      <td className="px-3 py-1.5 text-right tabular-nums text-gray-500">{money(l.unitPrice)}</td>
                                      <td className="py-1.5 pl-3 text-right font-medium tabular-nums text-gray-900">
                                        {money(l.amount)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot>
                                  <tr className="border-t border-gray-200">
                                    <td
                                      colSpan={4}
                                      className="py-1.5 pr-3 text-right text-[10px] font-semibold uppercase tracking-wider text-gray-400"
                                    >
                                      Estimated total
                                    </td>
                                    <td className="py-1.5 pl-3 text-right font-bold tabular-nums text-gray-900">
                                      {money(estimatedTotal(r))}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                              <p className="mt-1.5 text-[10px] text-gray-400">Estimate only — no payment taken on a prebook.</p>
                              {r.notes ? <div className="mt-2 text-[11px] italic text-gray-500">“{r.notes}”</div> : null}
                            </div>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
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
          total={filtered.length}
          pageSize={PAGE_SIZE}
          onPage={setPage}
          summary={filtered.length ? summary : null}
        />
      ) : null}
    </>
  );
}
