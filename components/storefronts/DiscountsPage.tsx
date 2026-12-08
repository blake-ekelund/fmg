"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Copy,
  List,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  TicketPercent,
  Trash2,
  X,
} from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import {
  Pager,
  SkeletonRows,
  TableHead,
  listPageCls,
} from "@/components/listPage";
import { useBrand } from "@/components/BrandContext";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { SAGE_DISCOUNT_EVENT } from "@/components/HelpAssistant";
import ViewOnlyBadge, { useCanEditCatalog } from "@/components/ViewOnlyBadge";
import DiscountWizard from "./discounts/DiscountWizard";
import DiscountDetail from "./discounts/DiscountDetail";
import { CodesModal, DeleteDiscountModal } from "./discounts/DiscountModals";
import {
  BRAND_LABEL,
  STATUS_CHIP,
  STATUS_LABEL,
  STATUS_ORDER,
  ZERO_METRIC,
  authHeader,
  dateWindowLabel,
  discountLabel,
  fmtMoney,
  scopeLabel,
  statusOf,
  type Batch,
  type CodeMetrics,
  type Discount,
  type Metric,
  type Status,
} from "./discounts/shared";

type SortKey = "code" | "store" | "value" | "status" | "window" | "uses" | "spent" | "discount";
type SortDir = "asc" | "desc";
const NUMERIC_KEYS = new Set<SortKey>(["value", "uses", "spent", "discount"]);
const STORE_RANK: Record<Discount["brand"], number> = { Sassy: 0, NI: 1, both: 2 };
const STATUS_RANK: Record<Status, number> = { active: 0, scheduled: 1, expired: 2, paused: 3 };

const PAGE_SIZE = 25;

/** The two kinds of code: one everyone types, or a batch of one-time codes. */
type Kind = "shared" | "single";
const KINDS: Kind[] = ["shared", "single"];
const kindOf = (d: Discount): Kind => (d.unique_codes ? "single" : "shared");


export default function DiscountsPage() {
  const { brand: storeFilter } = useBrand(); // global toggle in the top bar: "all" | "Sassy" | "NI"
  const canEdit = useCanEditCatalog(); // customer care sees codes but never changes them
  const storeKey: keyof CodeMetrics = storeFilter === "Sassy" ? "sassy" : storeFilter === "NI" ? "ni" : "all";

  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [metrics, setMetrics] = useState<Record<string, CodeMetrics>>({});
  const [batches, setBatches] = useState<Record<string, Batch>>({});
  const [ordersConnected, setOrdersConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // What's open. Ids rather than rows, so each always shows the latest copy.
  const [wizard, setWizard] = useState<{ editingId: string | null } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [codesFor, setCodesFor] = useState<Discount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Discount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // List controls
  const [query, setQuery] = useState("");
  // Each filter holds every choice ticked; none ticked means all.
  const [statusFilter, setStatusFilter] = useState<Status[]>([]);
  const [kindFilter, setKindFilter] = useState<Kind[]>([]);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(0);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/storefront-discounts", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setNeedsMigration(!!json?.needsMigration);
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setNeedsMigration(false);
      setDiscounts(json.discounts as Discount[]);
      setMetrics((json.metrics as Record<string, CodeMetrics>) ?? {});
      setBatches((json.batches as Record<string, Batch>) ?? {});
      setOrdersConnected(!!json.ordersConnected);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await reload();
      setLoading(false);
    })();
  }, [reload]);

  // A code Sage just created shows up without a page reload.
  useEffect(() => {
    const onSage = () => void reload();
    window.addEventListener(SAGE_DISCOUNT_EVENT, onSage);
    return () => window.removeEventListener(SAGE_DISCOUNT_EVENT, onSage);
  }, [reload]);

  // Any change to what's listed goes back to the first page.
  useEffect(() => {
    setPage(0);
  }, [storeFilter, statusFilter, kindFilter, query]);

  const metricFor = useCallback(
    (d: Discount): Metric => {
      // A unique-code batch is "used" by redeeming a generated code; uses come
      // from the batch's redeemed count, not from shared-code order matching.
      if (d.unique_codes) {
        return { uses: batches[d.id]?.redeemed ?? 0, spent: 0, discount: 0 };
      }
      return metrics[d.code.toUpperCase()]?.[storeKey] ?? ZERO_METRIC;
    },
    [metrics, batches, storeKey],
  );

  function onSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(NUMERIC_KEYS.has(key) ? "desc" : "asc");
    }
  }

  /* The store toggle scopes everything on the page — the tiles, the status
     counts and the list. A "both"-brand code belongs to either store. */
  const inStore = useMemo(
    () =>
      discounts.filter((d) => {
        if (storeFilter === "Sassy") return d.brand === "Sassy" || d.brand === "both";
        if (storeFilter === "NI") return d.brand === "NI" || d.brand === "both";
        return true;
      }),
    [discounts, storeFilter],
  );

  const statusCounts = useMemo(() => {
    const c: Record<Status, number> = { active: 0, scheduled: 0, expired: 0, paused: 0 };
    for (const d of inStore) c[statusOf(d)] += 1;
    return c;
  }, [inStore]);

  const kindCounts = useMemo(() => {
    const c: Record<Kind, number> = { shared: 0, single: 0 };
    for (const d of inStore) c[kindOf(d)] += 1;
    return c;
  }, [inStore]);

  const totals = useMemo(
    () =>
      inStore.reduce(
        (acc, d) => {
          const m = metricFor(d);
          acc.uses += m.uses;
          acc.spent += m.spent;
          acc.discount += m.discount;
          return acc;
        },
        { uses: 0, spent: 0, discount: 0 },
      ),
    [inStore, metricFor],
  );

  // Search and status narrow the list only; `totals` stays on the whole store.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = inStore.filter((d) => {
      if (statusFilter.length && !statusFilter.includes(statusOf(d))) return false;
      if (kindFilter.length && !kindFilter.includes(kindOf(d))) return false;
      if (!q) return true;
      return (
        d.code.toLowerCase().includes(q) ||
        (d.note ?? "").toLowerCase().includes(q) ||
        discountLabel(d).toLowerCase().includes(q) ||
        (scopeLabel(d) ?? "").toLowerCase().includes(q)
      );
    });

    if (sortKey) {
      const dir = sortDir === "asc" ? 1 : -1;
      const startMs = (d: Discount) => new Date(d.starts_at ?? d.created_at).getTime();
      rows.sort((a, b) => {
        let c = 0;
        switch (sortKey) {
          case "code":
            c = a.code.localeCompare(b.code);
            break;
          case "store":
            c = STORE_RANK[a.brand] - STORE_RANK[b.brand];
            break;
          case "value":
            c = a.value - b.value;
            break;
          case "status":
            c = STATUS_RANK[statusOf(a)] - STATUS_RANK[statusOf(b)];
            break;
          case "window":
            c = startMs(a) - startMs(b);
            break;
          case "uses":
            c = metricFor(a).uses - metricFor(b).uses;
            break;
          case "spent":
            c = metricFor(a).spent - metricFor(b).spent;
            break;
          case "discount":
            c = metricFor(a).discount - metricFor(b).discount;
            break;
        }
        return dir * c;
      });
    }
    return rows;
  }, [inStore, statusFilter, kindFilter, query, sortKey, sortDir, metricFor]);

  const shownTotals = useMemo(
    () =>
      filtered.reduce(
        (acc, d) => {
          const m = metricFor(d);
          acc.uses += m.uses;
          acc.spent += m.spent;
          acc.discount += m.discount;
          return acc;
        },
        { uses: 0, spent: 0, discount: 0 },
      ),
    [filtered, metricFor],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pageCount - 1);
  const paged = filtered.slice(clampedPage * PAGE_SIZE, clampedPage * PAGE_SIZE + PAGE_SIZE);
  const isFiltering = query.trim() !== "" || statusFilter.length + kindFilter.length > 0;
  function clearFilters() {
    setQuery("");
    setStatusFilter([]);
    setKindFilter([]);
  }

  const detail = detailId ? (discounts.find((d) => d.id === detailId) ?? null) : null;
  const editing = wizard?.editingId ? (discounts.find((d) => d.id === wizard.editingId) ?? null) : null;

  const closeWizard = useCallback(() => setWizard(null), []);
  const closeDetail = useCallback(() => setDetailId(null), []);

  async function toggleActive(d: Discount) {
    setBusyId(d.id);
    try {
      const res = await fetch("/api/storefront-discounts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ id: d.id, active: !d.active }),
      });
      const json = await res.json();
      if (res.ok) {
        setDiscounts((prev) => prev.map((x) => (x.id === d.id ? (json.discount as Discount) : x)));
      } else {
        setError(json?.error ?? `Failed (${res.status})`);
      }
    } finally {
      setBusyId(null);
    }
  }

  /** Copy the code as shoppers type it, and tick the button for a moment. */
  async function copyCode(d: Discount) {
    try {
      await navigator.clipboard.writeText(d.code);
      setCopiedId(d.id);
      window.setTimeout(() => setCopiedId((id) => (id === d.id ? null : id)), 1500);
    } catch {
      setError("Couldn't copy the code. Select it and copy it by hand.");
    }
  }

  function askDelete(d: Discount) {
    setDeleteError(null);
    setDeleteTarget(d);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const d = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/storefront-discounts", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ id: d.id }),
      });
      if (res.ok) {
        setDiscounts((prev) => prev.filter((x) => x.id !== d.id));
        if (wizard?.editingId === d.id) setWizard(null);
        if (detailId === d.id) setDetailId(null);
        if (codesFor?.id === d.id) setCodesFor(null);
        setDeleteTarget(null);
      } else {
        const json = await res.json().catch(() => null);
        setDeleteError(json?.error ?? `Failed (${res.status})`);
      }
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  }

  function SortHeader({ label, sortKey: key, numeric }: { label: string; sortKey: SortKey; numeric?: boolean }) {
    const active = sortKey === key;
    return (
      <th
        scope="col"
        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
        className={clsx("px-4 py-2.5 text-[10px] font-medium uppercase tracking-wider text-ink-muted", numeric ? "text-right" : "text-left")}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className={clsx(
            "inline-flex items-center gap-1 uppercase tracking-wider transition hover:text-ink",
            numeric && "flex-row-reverse",
            active && "text-ink",
          )}
        >
          {label}
          {active ? sortDir === "asc" ? <ChevronUp size={11} /> : <ChevronDown size={11} /> : null}
        </button>
      </th>
    );
  }

  /** The row's own buttons must not also open the drawer. */
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <div className={listPageCls}>
      <PageMeta
        title="Discounts"
        description="Sassy and NI discount codes — checkout honors active codes within their dates."
      />

      {needsMigration ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            One step to activate: the discounts tables ship with the pending database migrations — run{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 text-[12px]">npx supabase db push</code> from the fmg
            folder, then refresh.
          </span>
        </div>
      ) : error ? (
        <div className="flex items-start gap-2 rounded-xl border border-critical/20 bg-critical-soft px-4 py-3 text-sm text-critical">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {/* One toolbar row, like Products. Status counts follow the store
          toggle in the top bar; usage totals live in the table footer. */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="group relative min-w-[200px] max-w-[420px] flex-1">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle transition-[transform,color] duration-300 group-focus-within:scale-110 group-focus-within:-rotate-12 group-focus-within:text-brand-600 motion-reduce:transition-none"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search codes…"
            aria-label="Search codes"
            className="glass-input w-full pl-9 pr-8 placeholder:text-ink-subtle"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
            >
              <X size={12} />
            </button>
          ) : null}
        </div>
        <MultiSelectFilter
          selected={statusFilter}
          onChange={(v) => setStatusFilter(STATUS_ORDER.filter((k) => v.includes(k)))}
          options={STATUS_ORDER.map((k) => ({ value: k, label: `${STATUS_LABEL[k]} (${statusCounts[k]})` }))}
          icon={<CircleDot size={15} className="icon-dot shrink-0" />}
          placeholder="All statuses"
          searchPlaceholder="Type a status…"
          noun="statuses"
        />
        <MultiSelectFilter
          selected={kindFilter}
          onChange={(v) => setKindFilter(KINDS.filter((k) => v.includes(k)))}
          options={[
            { value: "shared", label: `Shared code (${kindCounts.shared})` },
            { value: "single", label: `Single-use codes (${kindCounts.single})` },
          ]}
          icon={<TicketPercent size={15} className="icon-sway shrink-0" />}
          placeholder="All code types"
          searchPlaceholder="Type a code type…"
          noun="types"
          title="A shared code everyone types, or a batch of one-time codes"
        />
        {isFiltering ? (
          <button type="button" onClick={clearFilters} className="sales-fade group inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink">
            <RotateCcw size={12} className="transition-transform duration-500 group-hover:-rotate-180 motion-reduce:transition-none" /> Reset filters
          </button>
        ) : null}
        <div className="ml-auto shrink-0">
          {canEdit ? (
            <button type="button" onClick={() => setWizard({ editingId: null })} className="glass-btn glass-btn-primary">
              <Plus size={15} className="icon-turn" /> New code
            </button>
          ) : (
            <ViewOnlyBadge />
          )}
        </div>
      </div>

      {loading ? (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-xs">
            <TableHead
              cols={["Code", "Store", "Discount", "Status", "Uses", "Sales", "Discount given", ""].map((label) => ({ label }))}
            />
            <SkeletonRows cols={8} />
          </table>
        </div>
      ) : discounts.length === 0 && !needsMigration ? (
        <div className="glass-card px-5 py-12 text-center">
          <TicketPercent size={24} className="mx-auto text-ink-subtle" />
          <p className="mt-2 text-sm font-medium text-ink">No discount codes yet</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-ink-muted">
            The Sassy newsletter promises 15% off the first order, so that&apos;s a natural first one.
          </p>
          <div className={clsx("mt-4 flex justify-center gap-2", !canEdit && "hidden")}>
            <button
              type="button"
              onClick={() => setWizard({ editingId: null })}
              className="glass-btn glass-btn-primary"
            >
              <Plus size={15} className="icon-turn" /> New code
            </button>
          </div>
        </div>
      ) : discounts.length > 0 ? (
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="glass-card px-5 py-12 text-center">
              <Search size={22} className="mx-auto text-ink-subtle" />
              <p className="mt-2 text-sm font-medium text-ink">
                {isFiltering ? "No codes match" : "No codes for this store"}
              </p>
              {isFiltering ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-1.5 text-xs font-medium text-brand-700 hover:underline"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {/* Table — desktop. Click a row for the code's detail. */}
              <div className="glass-card hidden overflow-x-auto md:block">
                <table className="w-full min-w-[820px] text-xs">
                  <thead className="glass-table-head">
                    <tr>
                      <SortHeader label="Code" sortKey="code" />
                      <SortHeader label="Store" sortKey="store" />
                      <SortHeader label="Discount" sortKey="value" />
                      <SortHeader label="Status" sortKey="status" />
                      <SortHeader label="Uses" sortKey="uses" numeric />
                      <SortHeader label="Sales" sortKey="spent" numeric />
                      <SortHeader label="Discount given" sortKey="discount" numeric />
                      <th scope="col" className="px-4 py-2.5 text-left text-[10px] font-medium uppercase tracking-wider text-ink-muted">
                        On / off
                      </th>
                    </tr>
                  </thead>
                  <tbody
                    key={[storeFilter, query, statusFilter.join(), kindFilter.join(), sortKey, sortDir, clampedPage].join("|")}
                    className="glass-rows rows-settle"
                  >
                    {paged.map((d) => {
                      const status = statusOf(d);
                      const m = metricFor(d);
                      const batch = batches[d.id];
                      const quiet = status === "expired" || status === "paused";
                      const extras = [
                        d.min_subtotal ? `min $${d.min_subtotal}` : null,
                        d.per_customer_limit ? `${d.per_customer_limit} per customer` : null,
                      ].filter(Boolean);
                      return (
                        <tr
                          key={d.id}
                          onClick={() => setDetailId(d.id)}
                          className={clsx(
                            "group cursor-pointer transition-colors hover:bg-white/60",
                            detailId === d.id && "bg-brand-50/60",
                          )}
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-center gap-2">
                              {/* The one focusable way into the detail, for keyboards. */}
                              <button
                                type="button"
                                onClick={stop(() => setDetailId(d.id))}
                                aria-label={`Open ${d.code}`}
                                className={clsx(
                                  "rounded-md px-2 py-1 font-mono text-xs font-semibold tracking-wide",
                                  quiet ? "bg-brand-700/8 text-ink-secondary" : "bg-brand-700 text-white",
                                )}
                              >
                                {d.code}
                              </button>
                              <button
                                type="button"
                                onClick={stop(() => void copyCode(d))}
                                aria-label={`Copy ${d.code}`}
                                title={copiedId === d.id ? "Copied" : "Copy the code"}
                                className={clsx(
                                  "rounded-md p-1 transition",
                                  copiedId === d.id
                                    ? "text-positive"
                                    : "text-ink-subtle opacity-0 hover:bg-brand-50/80 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100",
                                )}
                              >
                                {copiedId === d.id ? <Check size={13} /> : <Copy size={13} />}
                              </button>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-subtle">
                              <span className="whitespace-nowrap">{d.unique_codes ? "Single-use codes" : "One code for everyone"}</span>
                              {d.note ? (
                                <span className="max-w-[180px] truncate" title={d.note}>
                                  · {d.note}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 align-top font-medium text-ink-secondary">
                            {BRAND_LABEL[d.brand]}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="whitespace-nowrap font-medium text-ink">
                              {discountLabel(d)}
                              {scopeLabel(d) ? (
                                <span
                                  className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700"
                                  title={`Only applies to ${scopeLabel(d)}`}
                                >
                                  {scopeLabel(d)}
                                </span>
                              ) : null}
                            </div>
                            {extras.length ? (
                              <div className="mt-1 text-[11px] text-ink-subtle">{extras.join(" · ")}</div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span className={clsx("rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_CHIP[status])}>
                              {STATUS_LABEL[status]}
                            </span>
                            <div className="mt-1 whitespace-nowrap text-[11px] text-ink-subtle">{dateWindowLabel(d)}</div>
                          </td>
                          <td className="px-4 py-3 text-right align-top tabular-nums text-ink-secondary">
                            {d.unique_codes ? (
                              <div className="ml-auto w-20" title="redeemed / generated">
                                <div>
                                  {m.uses}
                                  <span className="text-ink-subtle">/{batch?.total ?? 0}</span>
                                </div>
                                <div className="mt-1 h-1 overflow-hidden rounded-full bg-brand-700/10">
                                  <div
                                    className="h-full rounded-full bg-brand-700"
                                    style={{ width: `${batch?.total ? Math.round((m.uses / batch.total) * 100) : 0}%` }}
                                  />
                                </div>
                              </div>
                            ) : m.uses > 0 ? (
                              m.uses.toLocaleString()
                            ) : (
                              <span className="text-ink-subtle">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right align-top tabular-nums text-ink-secondary">
                            {!d.unique_codes && m.uses > 0 ? fmtMoney(m.spent) : <span className="text-ink-subtle">—</span>}
                          </td>
                          <td className="px-4 py-3 text-right align-top tabular-nums text-ink-secondary">
                            {!d.unique_codes && m.uses > 0 ? fmtMoney(m.discount) : <span className="text-ink-subtle">—</span>}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-center gap-1.5">
                              <OnOffSwitch
                                on={d.active}
                                busy={busyId === d.id}
                                disabled={!canEdit}
                                label={d.active ? `Pause ${d.code}` : `Turn on ${d.code}`}
                                title={
                                  !canEdit
                                    ? d.active ? "On" : "Off"
                                    : status === "expired"
                                      ? "On, but past its end date. Edit the dates to bring it back."
                                      : d.active
                                        ? "On. Click to pause it."
                                        : "Off. Click to turn it on."
                                }
                                onToggle={() => void toggleActive(d)}
                              />
                              <div className="ml-auto flex items-center gap-1">
                                {d.unique_codes ? (
                                  <RowButton label={`Manage codes for ${d.code}`} onClick={stop(() => setCodesFor(d))}>
                                    <List size={12} /> Codes
                                  </RowButton>
                                ) : null}
                                {canEdit ? (
                                  <>
                                    <RowButton label={`Edit ${d.code}`} onClick={stop(() => setWizard({ editingId: d.id }))}>
                                      <Pencil size={12} /> Edit
                                    </RowButton>
                                    <RowIcon label={`Delete ${d.code}`} title="Delete" danger onClick={stop(() => askDelete(d))}>
                                      <Trash2 size={14} />
                                    </RowIcon>
                                  </>
                                ) : null}
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="glass-table-foot">
                    <tr className="text-xs font-medium text-ink-secondary">
                      <td className="px-4 py-2.5" colSpan={4}>
                        {isFiltering ? "Shown" : "Totals"} · {filtered.length} {filtered.length === 1 ? "code" : "codes"}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{shownTotals.uses.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmtMoney(shownTotals.spent)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{fmtMoney(shownTotals.discount)}</td>
                      <td className="px-4 py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile: one card per code — tap for the detail. */}
              <ul className="space-y-2 md:hidden">
                {paged.map((d) => {
                  const status = statusOf(d);
                  const m = metricFor(d);
                  const batch = batches[d.id];
                  return (
                    <li key={d.id} className="glass-card">
                      <div className="flex items-start gap-2 p-3">
                        <button type="button" onClick={() => setDetailId(d.id)} className="min-w-0 flex-1 text-left">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <code className="rounded-md bg-brand-700 px-2 py-1 font-mono text-xs font-semibold tracking-wide text-white">
                              {d.code}
                            </code>
                            <span className={clsx("rounded-full border px-2 py-0.5 text-[10px] font-medium", STATUS_CHIP[status])}>
                              {STATUS_LABEL[status]}
                            </span>
                            {d.unique_codes ? (
                              <span className="rounded-full border border-brand-900/8 bg-white/60 px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                                Single-use
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1.5 text-sm font-medium text-ink">
                            {discountLabel(d)}
                            {scopeLabel(d) ? (
                              <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700">
                                {scopeLabel(d)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-[11px] text-ink-subtle">
                            {BRAND_LABEL[d.brand]} · {dateWindowLabel(d)}
                          </div>
                          {/* Only the figures that mean something for this
                              code type — a batch has no per-code spend. */}
                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-secondary">
                            <span>
                              <span className="font-medium tabular-nums text-ink">
                                {d.unique_codes ? `${m.uses}/${batch?.total ?? 0}` : m.uses.toLocaleString()}
                              </span>{" "}
                              {d.unique_codes ? "redeemed" : "uses"}
                            </span>
                            {!d.unique_codes && m.uses > 0 ? (
                              <>
                                <span>
                                  <span className="font-medium tabular-nums text-ink">{fmtMoney(m.spent)}</span> spent
                                </span>
                                <span>
                                  <span className="font-medium tabular-nums text-warning">{fmtMoney(m.discount)}</span> given
                                </span>
                              </>
                            ) : null}
                          </div>
                        </button>

                        {/* Active toggle stays top-right, thumb-reachable */}
                        <span className="mt-0.5 inline-flex shrink-0">
                          <OnOffSwitch
                            on={d.active}
                            busy={busyId === d.id}
                            disabled={!canEdit}
                            label={d.active ? `Pause ${d.code}` : `Turn on ${d.code}`}
                            onToggle={() => void toggleActive(d)}
                          />
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <Pager page={clampedPage} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} onPage={setPage} />
            </>
          )}

          {totals.uses === 0 ? (
            <p className="text-xs text-ink-subtle">
              {ordersConnected
                ? "Uses, spend and discount given come from storefront orders that recorded the code."
                : "Usage numbers read from the storefront orders table once it's connected."}
            </p>
          ) : null}
        </div>
      ) : null}

      {detail ? (
        <DiscountDetail
          key={detail.id}
          discount={detail}
          metrics={metrics[detail.code.toUpperCase()]}
          batch={batches[detail.id]}
          busy={busyId === detail.id}
          covered={!!wizard || !!codesFor || !!deleteTarget}
          readOnly={!canEdit}
          onClose={closeDetail}
          onEdit={() => setWizard({ editingId: detail.id })}
          onToggle={() => toggleActive(detail)}
          onCodes={() => setCodesFor(detail)}
          onDelete={() => askDelete(detail)}
        />
      ) : null}

      {canEdit && wizard && (wizard.editingId === null || editing) ? (
        <DiscountWizard
          key={wizard.editingId ?? "new"}
          editing={editing}
          onClose={closeWizard}
          onSaved={(saved, { reload: needsReload, warning }) => {
            setDiscounts((prev) =>
              prev.some((x) => x.id === saved.id) ? prev.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...prev],
            );
            setError(warning ?? null);
            setWizard(null);
            if (needsReload) void reload();
          }}
        />
      ) : null}

      {codesFor ? <CodesModal discount={codesFor} readOnly={!canEdit} onClose={() => setCodesFor(null)} onChanged={reload} /> : null}

      {canEdit && deleteTarget ? (
        <DeleteDiscountModal
          discount={deleteTarget}
          batch={batches[deleteTarget.id]}
          uses={metrics[deleteTarget.code.toUpperCase()]?.all.uses ?? 0}
          deleting={deleting}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </div>
  );
}

/** On or off, said in a word: the switch that pauses a code. */
function OnOffSwitch({
  on,
  busy,
  disabled,
  label,
  title,
  onToggle,
}: {
  on: boolean;
  busy?: boolean;
  disabled?: boolean;
  label: string;
  title?: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={title}
      disabled={disabled || busy}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={clsx(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pr-1 text-[11px] font-medium transition",
        on ? "text-brand-700" : "text-ink-muted",
        disabled ? "cursor-default opacity-60" : "hover:text-ink",
      )}
    >
      <span
        className={clsx(
          "relative inline-flex h-[18px] w-8 items-center rounded-full transition-colors duration-200",
          on ? "bg-brand-700" : "bg-brand-900/15",
        )}
      >
        <span
          className={clsx(
            "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200",
            on ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </span>
      <span className="inline-flex w-5 justify-start">
        {busy ? <Loader2 size={12} className="animate-spin" /> : on ? "On" : "Off"}
      </span>
    </button>
  );
}

/** A row button that says what it does. */
function RowButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-lg border border-brand-900/10 bg-white/60 px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-brand-900/20 hover:bg-white hover:text-ink"
    >
      {children}
    </button>
  );
}

function RowIcon({
  label,
  title,
  danger,
  onClick,
  children,
}: {
  label: string;
  title: string;
  danger?: boolean;
  onClick: (e: React.MouseEvent) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={title}
      className={clsx(
        "rounded-lg p-1.5 text-ink-subtle transition",
        danger ? "hover:bg-critical-soft hover:text-critical" : "hover:bg-brand-50/80 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
