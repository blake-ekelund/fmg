"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ArrowLeft, Download, X } from "lucide-react";
import { Segmented } from "@/components/listPage";
import {
  DIM_LABEL,
  DIM_ORDER,
  DIM_PLURAL,
  applyFilters,
  breakdown,
  distinct,
  labelOf,
  money,
  monthly,
  orderRows,
  sortRows,
  toCsv,
  totals,
  type Dataset,
  type DimKey,
  type Fact,
  type Filter,
  type SortKey,
} from "./engine";
import { BreakdownList, Delta, Num, TrendBars, percent1, useCompare, wholeNumber } from "./parts";
import { useSalesOrder } from "./useSalesCube";

/** One step of a drill-down: the filters so far and what the step is looking at. */
export type DrillView = { filters: Filter[]; dim?: DimKey; sort?: SortKey; orderId?: number };

const LIST_STEP = 25;
const fmtDate = (d: string | null) => {
  if (!d) return "";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

/**
 * The drill-down drawer. It keeps a trail of views: each click on a row adds a
 * filter and a step, Back takes one off, and the last step can be one order
 * with its lines. The page's own filters (channel, brand, months, search) are
 * already applied to `facts`.
 */
export default function SalesDrawer({
  data,
  facts,
  scopeLabel,
  trail,
  setTrail,
}: {
  data: Dataset;
  /** The page's facts, before any drill filter. */
  facts: Fact[];
  /** What the page is already narrowed to, e.g. "Wholesale · Dec 2025 to Nov 2026". */
  scopeLabel: string;
  trail: DrillView[];
  setTrail: (next: DrillView[]) => void;
}) {
  const view = trail[trail.length - 1];
  const open = !!view;
  const close = () => setTrail([]);
  const push = (next: DrillView) => setTrail([...trail, next]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTrail([]);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, setTrail]);

  if (!view) return null;

  return (
    <div className="fixed inset-0 z-[70]">
      <button type="button" aria-label="Close" onClick={close} className="sales-fade absolute inset-0 cursor-default bg-brand-900/25 backdrop-blur-[2px]" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Sales detail"
        className="sales-drawer absolute inset-y-0 right-0 flex w-full max-w-[46rem] flex-col bg-white/95 shadow-2xl backdrop-blur-xl"
      >
        <header className="flex items-center gap-2 border-b border-brand-100 px-4 py-3">
          {trail.length > 1 && (
            <button
              type="button"
              onClick={() => setTrail(trail.slice(0, -1))}
              className="inline-flex items-center gap-1 rounded-lg border border-brand-100 bg-white px-2 py-1 text-xs font-medium text-ink-secondary hover:bg-brand-50"
            >
              <ArrowLeft size={13} /> Back
            </button>
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTrail([{ filters: [] }])}
              className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100"
              title="Back to everything on the page"
            >
              {scopeLabel}
            </button>
            {view.filters.map((f, i) => (
              <span key={`${f.dim}:${f.value}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-brand-600 py-1 pl-2.5 pr-1 text-[11px] font-medium text-white">
                <span className="text-white/70">{DIM_LABEL[f.dim]}</span>
                <span className="truncate">{labelOf(data, f.dim, f.value)}</span>
                <button
                  type="button"
                  aria-label={`Remove ${DIM_LABEL[f.dim]} filter`}
                  onClick={() => push({ filters: view.filters.filter((_, j) => j !== i) })}
                  className="rounded-full p-0.5 hover:bg-white/20"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
          <button type="button" onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-50 hover:text-ink">
            <X size={16} />
          </button>
        </header>

        {view.orderId !== undefined ? (
          <OrderView data={data} facts={facts} orderId={view.orderId} onPick={(f) => push({ filters: [f] })} />
        ) : (
          <ScopeView key={trail.length} data={data} facts={facts} view={view} push={push} />
        )}
      </aside>
    </div>
  );
}

/* ── A filtered slice: figures, trend, breakdowns, orders ─────────────── */

function ScopeView({ data, facts, view, push }: { data: Dataset; facts: Fact[]; view: DrillView; push: (v: DrillView) => void }) {
  const cmp = useCompare();
  const scoped = useMemo(() => applyFilters(facts, view.filters), [facts, view.filters]);
  const t = useMemo(() => totals(scoped), [scoped]);
  const months = useMemo(() => {
    const picked = view.filters.find((f) => f.dim === "month");
    // With a month picked the trend still shows the whole run, with that month marked.
    const rest = picked ? applyFilters(facts, view.filters.filter((f) => f.dim !== "month")) : scoped;
    const used = new Set(facts.map((f) => f.month));
    return { series: monthly(rest, data.months.filter((m) => used.has(m))), picked: picked?.value ?? null };
  }, [facts, scoped, view.filters, data.months]);

  // Offer the cuts that still say something: not already filtered, more than one value.
  const dims = useMemo(() => {
    const taken = new Set(view.filters.map((f) => f.dim));
    return DIM_ORDER.filter((d) => !taken.has(d) && distinct(scoped, d) > 1);
  }, [scoped, view.filters]);

  const [dim, setDim] = useState<DimKey | undefined>(view.dim);
  const [sort, setSort] = useState<SortKey>(view.sort ?? "largest");
  const [shown, setShown] = useState(LIST_STEP);
  const [ordersShown, setOrdersShown] = useState(LIST_STEP);
  const active = dim && dims.includes(dim) ? dim : dims[0];

  const rows = useMemo(() => (active ? sortRows(breakdown(scoped, active), sort) : []), [scoped, active, sort]);
  const orders = useMemo(() => orderRows(scoped), [scoped]);

  const last = view.filters[view.filters.length - 1];
  const title = last ? labelOf(data, last.dim, last.value) : "All sales";
  const margin = t.rev > 0 ? (t.rev - t.cost) / t.rev : null;
  const priorMargin = t.prior > 0 ? (t.prior - t.priorCost) / t.prior : null;

  const download = () => {
    const blob = new Blob([toCsv(data, scoped)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `sales ${title.replace(/[^\w ]+/g, " ").trim().slice(0, 60)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="sales-step min-h-0 flex-1 overflow-y-auto">
      <div className="px-5 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {last && <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">{DIM_LABEL[last.dim]}{last.dim === "sku" ? ` · ${last.value}` : ""}</div>}
            <h2 className="truncate text-xl font-semibold tracking-tight text-ink">{title}</h2>
          </div>
          <button
            type="button"
            onClick={download}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-100 bg-white px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-brand-50"
            title="Download every sales line in this view"
          >
            <Download size={13} /> Download lines
          </button>
        </div>

        <dl className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-brand-100 bg-brand-100">
          <Stat label="Revenue" value={<Num fromZero value={t.rev} format={money} />} delta={<Delta now={t.rev} before={t.prior} />} sub={t.prior ? `${money(t.prior)} ${cmp.short}` : undefined} />
          <Stat label="Orders" value={<Num fromZero value={t.orders} format={wholeNumber} />} delta={<Delta now={t.orders} before={t.priorOrders} format={wholeNumber} />} sub={t.priorOrders ? `${t.priorOrders.toLocaleString()} ${cmp.short}` : undefined} />
          <Stat
            label="Average order"
            value={<Num fromZero value={t.orders ? t.rev / t.orders : 0} format={money} />}
            delta={<Delta now={t.orders ? t.rev / t.orders : 0} before={t.priorOrders ? t.prior / t.priorOrders : 0} />}
            sub={t.priorOrders ? `${money(t.prior / t.priorOrders)} ${cmp.short}` : undefined}
          />
          <Stat label="Units" value={<Num fromZero value={t.units} format={wholeNumber} />} delta={<Delta now={t.units} before={t.priorUnits} format={wholeNumber} />} sub={t.units ? `${money(t.rev / t.units)} a unit` : undefined} />
          <Stat
            label="Customers"
            value={<Num fromZero value={t.customers} format={wholeNumber} />}
            delta={<Delta now={t.customers} before={t.priorCustomers} format={wholeNumber} />}
            sub={t.priorCustomers ? `${t.newCustomers} new, ${t.lostCustomers} not back` : undefined}
          />
          <Stat
            label="Margin"
            value={margin === null ? "n/a" : <Num fromZero value={margin * 100} format={percent1} />}
            delta={margin !== null && priorMargin !== null ? <Points now={margin} before={priorMargin} /> : null}
            sub={`${money(t.rev - t.cost)} after product cost`}
          />
        </dl>

        {months.series.length > 1 && (
          <section className="mt-5">
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Month by month</h3>
            <TrendBars
              size="sm"
              series={months.series}
              picked={months.picked}
              onPick={(m) =>
                push({
                  filters: months.picked === m ? view.filters.filter((f) => f.dim !== "month") : [...view.filters.filter((f) => f.dim !== "month"), { dim: "month", value: m }],
                })
              }
            />
          </section>
        )}
      </div>

      {active && (
        <section className="mt-5">
          <div className="flex flex-wrap items-center gap-2 px-5">
            <h3 className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Break down by</h3>
            {dims.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDim(d);
                  setShown(LIST_STEP);
                }}
                className={clsx(
                  "rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                  d === active ? "bg-brand-600 text-white" : "bg-brand-50 text-ink-secondary hover:bg-brand-100",
                )}
              >
                {DIM_LABEL[d]}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between px-5">
            <span className="text-[11px] text-ink-muted">
              {rows.length.toLocaleString()} {DIM_PLURAL[active]}
              {sort !== "largest" ? ` ${sort} against ${cmp.short}` : ""}. Click one to go deeper.
            </span>
            <Segmented
              label="Order rows by"
              value={sort}
              onChange={(v) => {
                setSort(v);
                setShown(LIST_STEP);
              }}
              options={[
                { key: "largest", label: "Largest" },
                { key: "growing", label: "Growing" },
                { key: "shrinking", label: "Shrinking" },
              ]}
            />
          </div>
          <div key={`${active}|${sort}`} className="sales-settle mt-2 border-y border-brand-100">
            {rows.length ? (
              <BreakdownList
                data={data}
                dim={active}
                rows={rows.slice(0, shown)}
                total={t.rev}
                mode={sort === "largest" ? "amount" : "change"}
                onPick={(value) => push({ filters: [...view.filters, { dim: active, value }] })}
              />
            ) : (
              <p className="px-5 py-6 text-center text-xs text-ink-muted">Nothing is {sort} here against {cmp.short}.</p>
            )}
          </div>
          {rows.length > shown && <More onClick={() => setShown(shown + 100)} label={`Show more (${(rows.length - shown).toLocaleString()} left)`} />}
        </section>
      )}

      <section className="mt-5 pb-8">
        <h3 className="px-5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          Orders ({orders.length.toLocaleString()})
        </h3>
        <div className="mt-2 border-y border-brand-100">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="glass-table-head text-left text-[10px] uppercase tracking-wider text-ink-muted">
                <th className="px-5 py-2 font-medium">Date</th>
                <th className="px-2 py-2 font-medium">Order</th>
                <th className="px-2 py-2 font-medium">Customer</th>
                <th className="px-2 py-2 text-right font-medium">Units</th>
                <th className="whitespace-nowrap px-5 py-2 text-right font-medium">{view.filters.length ? "In this view" : "Amount"}</th>
              </tr>
            </thead>
            <tbody className="glass-rows">
              {orders.slice(0, ordersShown).map((o) => (
                <tr key={o.id} onClick={() => push({ filters: view.filters, orderId: o.id })} className="cursor-pointer transition hover:bg-brand-50/70">
                  <td className="whitespace-nowrap px-5 py-2 tabular-nums text-ink-secondary">{fmtDate(o.date)}</td>
                  <td className="px-2 py-2 font-medium tabular-nums text-brand-600">{o.num}</td>
                  <td className="max-w-0 w-full truncate px-2 py-2 text-ink">{labelOf(data, "customer", o.customer)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-ink-secondary">{Math.round(o.units).toLocaleString()}</td>
                  <td className="px-5 py-2 text-right font-semibold tabular-nums text-ink">{money(o.rev)}</td>
                </tr>
              ))}
              {!orders.length && (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-xs text-ink-muted">
                    No orders in this period. Any figures above are from {cmp.short}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {orders.length > ordersShown && <More onClick={() => setOrdersShown(ordersShown + 100)} label={`Show more (${(orders.length - ordersShown).toLocaleString()} left)`} />}
      </section>
    </div>
  );
}

function Stat({ label, value, delta, sub }: { label: string; value: React.ReactNode; delta?: React.ReactNode; sub?: string }) {
  return (
    <div className="bg-white px-3.5 py-2.5">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{label}</dt>
      <dd className="mt-0.5 flex items-baseline gap-2">
        <span className="text-lg font-semibold tabular-nums text-ink">{value}</span>
        <span className="text-[11px]">{delta}</span>
      </dd>
      {sub && <dd className="truncate text-[11px] text-ink-muted">{sub}</dd>}
    </div>
  );
}

/** Change between two percentages, in points. */
export function Points({ now, before }: { now: number; before: number }) {
  const cmp = useCompare();
  const pts = (now - before) * 100;
  if (Math.abs(pts) < 0.05) return null;
  return (
    <span className={clsx("font-medium tabular-nums", pts >= 0 ? "text-emerald-700" : "text-red-600")} title={`${(before * 100).toFixed(1)}% ${cmp.span}`}>
      {pts >= 0 ? "▲" : "▼"} {Math.abs(pts).toFixed(1)} pts
    </span>
  );
}

function More({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <div className="px-5 pt-2">
      <button type="button" onClick={onClick} className="text-xs font-medium text-brand-600 hover:text-brand-700">
        {label}
      </button>
    </div>
  );
}

/* ── One order, down to its lines ─────────────────────────────────────── */

function OrderView({ data, facts, orderId, onPick }: { data: Dataset; facts: Fact[]; orderId: number; onPick: (f: Filter) => void }) {
  const { order, error } = useSalesOrder(orderId);
  // The lines the page counts as sales, known at once; the rest of the order follows.
  const lines = useMemo(() => data.facts.filter((f) => f.orderId === orderId), [data.facts, orderId]);
  const head = lines[0];
  const counted = useMemo(() => new Set(facts.filter((f) => f.orderId === orderId).map((f) => f.sku)), [facts, orderId]);
  const rev = lines.reduce((s, f) => s + f.rev, 0);
  const cost = lines.reduce((s, f) => s + f.cost, 0);
  const extras = order ? order.lines.filter((l) => !lines.some((f) => f.sku === l.sku) && !/^subtotal$/i.test((l.description || l.sku || "").trim())) : [];
  const place = (a: { name: string | null; address: string | null; city: string | null; state: string | null; zip: string | null }) =>
    [a.name, a.address, [a.city, a.state].filter(Boolean).join(", ") + (a.zip ? ` ${a.zip}` : "")].filter((x) => x && x.trim());

  if (!head) return <p className="p-6 text-sm text-ink-muted">That order isn&apos;t in the months on screen.</p>;

  return (
    <div className="sales-step min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">Order</div>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl font-semibold tracking-tight text-ink">{head.orderNum}</h2>
        <span className="text-sm text-ink-secondary">{fmtDate(head.date)}</span>
        {order?.status && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700">{order.status}</span>}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {(["customer", "state", "type", "agency", "rep", "source"] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => onPick({ dim: d, value: head[d] })}
            className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] text-ink-secondary hover:bg-brand-100"
            title={`See all sales for this ${DIM_LABEL[d].toLowerCase()}`}
          >
            <span className="text-ink-muted">{DIM_LABEL[d]}</span> <span className="font-medium text-ink">{labelOf(data, d, head[d])}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-brand-100">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="glass-table-head text-left text-[10px] uppercase tracking-wider text-ink-muted">
              <th className="px-3 py-2 font-medium">Product</th>
              <th className="px-2 py-2 text-right font-medium">Units</th>
              <th className="px-2 py-2 text-right font-medium">Each</th>
              <th className="px-2 py-2 text-right font-medium">Amount</th>
              <th className="px-3 py-2 text-right font-medium">Margin</th>
            </tr>
          </thead>
          <tbody className="glass-rows">
            {lines.map((f, i) => (
              <tr
                key={i}
                onClick={() => onPick({ dim: "sku", value: f.sku })}
                className={clsx("cursor-pointer transition hover:bg-brand-50/70", !counted.has(f.sku) && "opacity-60")}
                title={counted.has(f.sku) ? "See all sales of this product" : "Outside the filters on the page. Click to see all sales of this product."}
              >
                <td className="px-3 py-2">
                  <span className="block font-medium text-ink">{labelOf(data, "sku", f.sku)}</span>
                  <span className="block text-[11px] tabular-nums text-ink-muted">
                    {f.sku}
                    {f.fragrance !== "No fragrance" ? ` · ${f.fragrance}` : ""}
                  </span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums text-ink-secondary">{f.units.toLocaleString()}</td>
                <td className="px-2 py-2 text-right tabular-nums text-ink-secondary">{f.units ? `$${(f.rev / f.units).toFixed(2)}` : ""}</td>
                <td className="px-2 py-2 text-right font-semibold tabular-nums text-ink">${f.rev.toFixed(2)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink-secondary">{f.rev > 0 ? `${(((f.rev - f.cost) / f.rev) * 100).toFixed(0)}%` : ""}</td>
              </tr>
            ))}
            {extras.map((l, i) => (
              <tr key={`x${i}`} className="text-ink-muted">
                <td className="px-3 py-2">
                  {l.description || l.sku}
                  <span className="block text-[11px]">Not counted as product sales</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{l.fulfilled ?? l.ordered ?? ""}</td>
                <td />
                <td className="px-2 py-2 text-right tabular-nums">{l.price === null ? "" : `$${l.price.toFixed(2)}`}</td>
                <td />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="glass-table-foot text-[13px]">
              <td className="px-3 py-2 font-medium text-ink">Product sales</td>
              <td className="px-2 py-2 text-right tabular-nums text-ink-secondary">{lines.reduce((s, f) => s + f.units, 0).toLocaleString()}</td>
              <td />
              <td className="px-2 py-2 text-right font-semibold tabular-nums text-ink">${rev.toFixed(2)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-ink-secondary">{rev > 0 ? `${(((rev - cost) / rev) * 100).toFixed(0)}%` : ""}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {error && <p className="mt-4 text-xs text-red-700">{error}</p>}
      {!order && !error && <p className="mt-4 text-xs text-ink-muted">Loading the rest of the order…</p>}
      {order && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
          <Detail label="Order total in Fishbowl" lines={[order.orderTotal === null ? "" : `$${order.orderTotal.toFixed(2)}`]} />
          <Detail label="Customer PO" lines={[order.customerPo ?? ""]} />
          <Detail label="Ship to" lines={place(order.shipTo) as string[]} />
          <Detail label="Bill to" lines={place(order.billTo) as string[]} />
          <Detail label="Contact" lines={[order.contact ?? "", order.email ?? "", order.phone ?? ""]} />
          <Detail label="Dates" lines={[order.dateCreated ? `Entered ${fmtDate(order.dateCreated)}` : "", order.dateIssued ? `Issued ${fmtDate(order.dateIssued)}` : "", order.dateCompleted ? `Completed ${fmtDate(order.dateCompleted)}` : ""]} />
        </dl>
      )}
    </div>
  );
}

function Detail({ label, lines }: { label: string; lines: string[] }) {
  const shown = lines.filter((l) => l && l.trim());
  if (!shown.length) return null;
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{label}</dt>
      {shown.map((l, i) => (
        <dd key={i} className="truncate text-ink">
          {l}
        </dd>
      ))}
    </div>
  );
}
