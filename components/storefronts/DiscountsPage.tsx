"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  DollarSign,
  Hash,
  List,
  Loader2,
  Pencil,
  Plus,
  Scissors,
  Search,
  Sparkles,
  TicketPercent,
  Trash2,
  X,
} from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { useBrand } from "@/components/BrandContext";
import { SAGE_DISCOUNT_EVENT, openHelpAssistant } from "@/components/HelpAssistant";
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

type SortKey = "code" | "value" | "status" | "window" | "uses" | "spent" | "discount";
type SortDir = "asc" | "desc";
const NUMERIC_KEYS = new Set<SortKey>(["value", "uses", "spent", "discount"]);
const STATUS_RANK: Record<Status, number> = { active: 0, scheduled: 1, expired: 2, paused: 3 };

const PAGE_SIZE = 10;

const startWithSage = () => openHelpAssistant("I'd like to create a new discount code.", { fresh: true });

export default function DiscountsPage() {
  const { brand: storeFilter } = useBrand(); // global toggle in the top bar: "all" | "Sassy" | "NI"
  const storeKey: keyof CodeMetrics = storeFilter === "Sassy" ? "sassy" : storeFilter === "NI" ? "ni" : "all";

  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [metrics, setMetrics] = useState<Record<string, CodeMetrics>>({});
  const [batches, setBatches] = useState<Record<string, Batch>>({});
  const [ordersConnected, setOrdersConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // What's open. Ids rather than rows, so each always shows the latest copy.
  const [wizard, setWizard] = useState<{ editingId: string | null } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [codesFor, setCodesFor] = useState<Discount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Discount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // List controls
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "all">("all");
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
  }, [storeFilter, statusFilter, query]);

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

  // Search and status narrow the list only; the tiles stay on the whole store.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = inStore.filter((d) => {
      if (statusFilter !== "all" && statusOf(d) !== statusFilter) return false;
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
  }, [inStore, statusFilter, query, sortKey, sortDir, metricFor]);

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
  const isFiltering = query.trim() !== "" || statusFilter !== "all";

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
        className={clsx("px-4 py-2.5 text-xs font-medium text-ink-muted", numeric ? "text-right" : "text-left")}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          className={clsx(
            "inline-flex items-center gap-1 transition hover:text-ink",
            numeric && "flex-row-reverse",
            active && "text-ink",
          )}
        >
          {label}
          {active ? sortDir === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} /> : null}
        </button>
      </th>
    );
  }

  /* One tint, not four: these are four readings of the same thing. Only
     "Discount given" is tinted, as the one figure that is money leaving. */
  const SUMMARY = [
    { label: "Active codes", value: String(statusCounts.active), icon: BadgeCheck, warn: false },
    { label: "Uses", value: totals.uses.toLocaleString(), icon: Hash, warn: false },
    { label: "Spent", value: fmtMoney(totals.spent), icon: DollarSign, warn: false },
    { label: "Discount given", value: fmtMoney(totals.discount), icon: Scissors, warn: true },
  ];

  const STATUS_TABS: { key: Status | "all"; label: string; count: number }[] = [
    { key: "all", label: "All", count: inStore.length },
    ...STATUS_ORDER.map((s) => ({ key: s, label: STATUS_LABEL[s], count: statusCounts[s] })),
  ];

  /** The row's own buttons must not also open the drawer. */
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };

  return (
    <div className="w-full space-y-5 p-6 md:px-8">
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

      {/* Summary — the whole store, whatever the list below is filtered to. */}
      {discounts.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {SUMMARY.map((s) => (
            <div key={s.label} className="rounded-xl border border-line bg-surface px-4 py-3.5 shadow-card">
              <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                <s.icon size={13} className={s.warn ? "text-warning" : "text-brand-700"} />
                {s.label}
              </div>
              <div className={clsx("mt-1 text-2xl font-semibold tabular-nums", s.warn && totals.discount > 0 ? "text-warning" : "text-ink")}>
                {s.value}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        {discounts.length > 0 ? (
          <div className="relative min-w-[200px] flex-1 md:max-w-xs">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search codes"
              aria-label="Search codes"
              className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-8 text-sm text-ink outline-none transition placeholder:text-ink-subtle focus:border-brand-400"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
              >
                <X size={13} />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          {/* Sage asks the form's questions one at a time and creates the code. */}
          <button
            type="button"
            onClick={startWithSage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink"
          >
            <Sparkles size={14} /> Create with Sage
          </button>
          <button
            type="button"
            onClick={() => setWizard({ editingId: null })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700"
          >
            <Plus size={14} /> New code
          </button>
        </div>
      </div>

      {/* Status filter — counts follow the store toggle. */}
      {discounts.length > 0 ? (
        <div className="-mt-1 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by status">
          {STATUS_TABS.map((t) => {
            const on = statusFilter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setStatusFilter(t.key)}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition",
                  on
                    ? "border-brand-700 bg-brand-700 text-white"
                    : "border-line bg-surface text-ink-secondary hover:border-line-strong",
                  !on && t.count === 0 && "text-ink-subtle",
                )}
              >
                {t.label}
                <span className={clsx("tabular-nums", on ? "text-white/80" : "text-ink-subtle")}>{t.count}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-ink-muted">
          <Loader2 size={15} className="animate-spin" /> Loading discounts…
        </div>
      ) : discounts.length === 0 && !needsMigration ? (
        <div className="rounded-xl border border-dashed border-line px-5 py-12 text-center">
          <TicketPercent size={24} className="mx-auto text-ink-subtle" />
          <p className="mt-2 text-sm font-medium text-ink">No discount codes yet</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-ink-muted">
            The Sassy newsletter promises 15% off the first order, so that&apos;s a natural first one.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={startWithSage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong"
            >
              <Sparkles size={13} /> Create with Sage
            </button>
            <button
              type="button"
              onClick={() => setWizard({ editingId: null })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
            >
              <Plus size={13} /> New code
            </button>
          </div>
        </div>
      ) : discounts.length > 0 ? (
        <div className="space-y-3">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-5 py-12 text-center">
              <Search size={22} className="mx-auto text-ink-subtle" />
              <p className="mt-2 text-sm font-medium text-ink">
                {isFiltering ? "No codes match" : "No codes for this store"}
              </p>
              {isFiltering ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                  className="mt-1.5 text-xs font-medium text-brand-700 hover:underline"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {/* Table — desktop. Click a row for the code's detail. */}
              <div className="hidden overflow-x-auto rounded-xl border border-line bg-surface shadow-card md:block">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="border-b border-line bg-surface-muted">
                    <tr>
                      <SortHeader label="Code" sortKey="code" />
                      <SortHeader label="Discount" sortKey="value" />
                      <SortHeader label="Status" sortKey="status" />
                      <SortHeader label="Dates" sortKey="window" />
                      <SortHeader label="Uses" sortKey="uses" numeric />
                      <SortHeader label="Spent" sortKey="spent" numeric />
                      <SortHeader label="Discount given" sortKey="discount" numeric />
                      <th className="px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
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
                            "cursor-pointer transition hover:bg-surface-muted",
                            detailId === d.id && "bg-brand-50/50",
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
                                  quiet ? "bg-surface-sunken text-ink-secondary" : "bg-brand-900 text-white",
                                )}
                              >
                                {d.code}
                              </button>
                              {d.unique_codes ? (
                                <span className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[10px] font-medium text-ink-muted">
                                  Single-use
                                </span>
                              ) : null}
                            </div>
                            {/* Brand lives here rather than in its own column —
                                it's an attribute of the code. */}
                            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-subtle">
                              <span>{BRAND_LABEL[d.brand]}</span>
                              {d.note ? (
                                <span className="max-w-[180px] truncate" title={d.note}>
                                  · {d.note}
                                </span>
                              ) : null}
                            </div>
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
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 align-top text-xs text-ink-muted">
                            {dateWindowLabel(d)}
                          </td>
                          <td className="px-4 py-3 text-right align-top tabular-nums text-ink-secondary">
                            {d.unique_codes ? (
                              <div className="ml-auto w-20" title="redeemed / generated">
                                <div>
                                  {m.uses}
                                  <span className="text-ink-subtle">/{batch?.total ?? 0}</span>
                                </div>
                                <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-sunken">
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
                            <div className="flex items-center justify-end gap-1">
                              {busyId === d.id ? (
                                <Loader2 size={15} className="mr-1 animate-spin text-ink-subtle" />
                              ) : (
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={d.active}
                                  aria-label={d.active ? `Pause ${d.code}` : `Activate ${d.code}`}
                                  onClick={stop(() => toggleActive(d))}
                                  title={d.active ? "On — click to pause" : "Paused — click to turn on"}
                                  className={clsx(
                                    "mr-1 flex h-5 w-5 items-center justify-center rounded-md border transition",
                                    d.active
                                      ? "border-brand-700 bg-brand-700 text-white"
                                      : "border-line-strong bg-surface text-transparent hover:border-ink-subtle",
                                  )}
                                >
                                  <Check size={13} strokeWidth={3} />
                                </button>
                              )}
                              {d.unique_codes ? (
                                <RowIcon label={`Manage codes for ${d.code}`} title="Codes" onClick={stop(() => setCodesFor(d))}>
                                  <List size={14} />
                                </RowIcon>
                              ) : null}
                              <RowIcon label={`Edit ${d.code}`} title="Edit" onClick={stop(() => setWizard({ editingId: d.id }))}>
                                <Pencil size={14} />
                              </RowIcon>
                              <RowIcon label={`Delete ${d.code}`} title="Delete" danger onClick={stop(() => askDelete(d))}>
                                <Trash2 size={14} />
                              </RowIcon>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-line bg-surface-muted">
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
                    <li key={d.id} className="rounded-xl border border-line bg-surface shadow-card">
                      <div className="flex items-start gap-2 p-3">
                        <button type="button" onClick={() => setDetailId(d.id)} className="min-w-0 flex-1 text-left">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <code className="rounded-md bg-brand-900 px-2 py-1 font-mono text-xs font-semibold tracking-wide text-white">
                              {d.code}
                            </code>
                            <span className={clsx("rounded-full border px-2 py-0.5 text-[10px] font-medium", STATUS_CHIP[status])}>
                              {STATUS_LABEL[status]}
                            </span>
                            {d.unique_codes ? (
                              <span className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[10px] font-medium text-ink-muted">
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
                        {busyId === d.id ? (
                          <Loader2 size={15} className="mt-1 shrink-0 animate-spin text-ink-subtle" />
                        ) : (
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={d.active}
                            aria-label={d.active ? `Pause ${d.code}` : `Activate ${d.code}`}
                            onClick={() => toggleActive(d)}
                            className={clsx(
                              "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition",
                              d.active
                                ? "border-brand-700 bg-brand-700 text-white"
                                : "border-line-strong bg-surface text-transparent",
                            )}
                          >
                            <Check size={14} strokeWidth={3} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Pagination */}
              {filtered.length > PAGE_SIZE ? (
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <span>
                    Showing {clampedPage * PAGE_SIZE + 1}–{Math.min((clampedPage + 1) * PAGE_SIZE, filtered.length)} of{" "}
                    {filtered.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage(clampedPage - 1)}
                      disabled={clampedPage === 0}
                      className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1.5 font-medium text-ink-secondary transition hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft size={14} /> Prev
                    </button>
                    <span className="tabular-nums">
                      Page {clampedPage + 1} of {pageCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPage(clampedPage + 1)}
                      disabled={clampedPage >= pageCount - 1}
                      className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1.5 font-medium text-ink-secondary transition hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              ) : null}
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
          onClose={closeDetail}
          onEdit={() => setWizard({ editingId: detail.id })}
          onToggle={() => toggleActive(detail)}
          onCodes={() => setCodesFor(detail)}
          onDelete={() => askDelete(detail)}
        />
      ) : null}

      {wizard && (wizard.editingId === null || editing) ? (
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

      {codesFor ? <CodesModal discount={codesFor} onClose={() => setCodesFor(null)} onChanged={reload} /> : null}

      {deleteTarget ? (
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
        danger ? "hover:bg-critical-soft hover:text-critical" : "hover:bg-surface-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}
