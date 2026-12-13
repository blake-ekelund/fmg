"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import clsx from "clsx";
import { ArrowUpRight, Search } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { useBrand } from "@/components/BrandContext";
import { Segmented, FilterSelect } from "@/components/listPage";
import { Trailing12MonthMatrix } from "./TTMMatrix";
import { CHANNEL_LABEL, type MatrixMode, type SalesChannel } from "./constants";
import {
  DIM_LABEL,
  DIM_PLURAL,
  LAST_YEAR,
  breakdown,
  distinct,
  money,
  monthLabel,
  monthly,
  sortRows,
  totals,
  type DimKey,
  type Fact,
  type SortKey,
} from "./cube/engine";
import { BreakdownList, CompareContext, Delta, Num, TrendBars, percent1, wholeNumber } from "./cube/parts";
import { COMPARE_LABEL, MAX_MONTHS, addDays, addMonthsToDate, compareWording, comparisonFor, isDate, iso, monthsApart, presetRange, rangeLabel, type CompareKind } from "./cube/periods";
import SalesDrawer, { Points, type DrillView } from "./cube/SalesDrawer";
import { useSalesCube, type CustomSpan } from "./cube/useSalesCube";

export type { MatrixMode };

type Range = "12" | "ytd" | "3" | "1" | "custom";
const RANGE_LABEL: Record<Range, string> = { "12": "12 months", ytd: "Year to date", "3": "3 months", "1": "Month", custom: "Custom dates" };

/** Two dates kept in order and no more than MAX_MONTHS apart, whichever end was just changed. */
function fitDates(from: string, to: string, changed: "from" | "to"): { from: string; to: string } {
  if (from > to) return changed === "from" ? { from, to: from } : { from: to, to };
  if (monthsApart(from, to) < MAX_MONTHS) return { from, to };
  return changed === "from" ? { from, to: addDays(addMonthsToDate(from, MAX_MONTHS), -1) } : { from: addDays(addMonthsToDate(to, -MAX_MONTHS), 1), to };
}

/** The cuts shown as cards on the page, in order. One-value cuts are left out. */
const CARDS: DimKey[] = ["line", "customer", "state", "type", "agency", "rep", "source", "fragrance", "segment", "brand"];
const MOVER_DIMS: DimKey[] = ["line", "customer", "state", "agency"];
const CARD_ROWS = 7;

/**
 * Sales Analysis: one page for the whole business, with a switch for
 * wholesale or D2C alone (kept in the address bar as ?channel=).
 *
 * The page is the view from the top: the headline figures, the year's run,
 * what changed, and the same revenue cut by every angle the orders carry.
 * Every figure, bar and row opens the drawer, which keeps narrowing down to
 * one order and its lines.
 */
export default function SalesPage() {
  const params = useSearchParams();
  const { brand } = useBrand();
  const now = new Date();

  const [year, setYear] = useState(Number(params.get("year")) || now.getFullYear());
  const [month, setMonth] = useState(Number(params.get("month")) || now.getMonth() + 1);
  const [channel, setChannel] = useState<SalesChannel>(() => {
    const c = params.get("channel");
    return c === "wholesale" || c === "d2c" ? c : "all";
  });
  const [today] = useState(() => iso(new Date()));
  const urlDates = isDate(params.get("from")) && isDate(params.get("to")) && params.get("from")! <= params.get("to")!;
  const [range, setRange] = useState<Range>(urlDates ? "custom" : "12");
  // Chosen dates for the period, and for the comparison when it has its own.
  const [dates, setDates] = useState(() => (urlDates ? fitDates(params.get("from")!, params.get("to")!, "from") : { from: `${today.slice(0, 8)}01`, to: today }));
  const urlCompare = isDate(params.get("cfrom")) && isDate(params.get("cto")) && params.get("cfrom")! <= params.get("cto")!;
  const [cmpKind, setCmpKind] = useState<CompareKind>(() => (urlCompare ? "custom" : params.get("cmp") === "prev" ? "prev" : "year"));
  const [cmpDates, setCmpDates] = useState(() => (urlCompare ? fitDates(params.get("cfrom")!, params.get("cto")!, "from") : comparisonFor({ from: `${today.slice(0, 8)}01`, to: today }, "year", today)));
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [mode, setMode] = useState<MatrixMode>("products");
  const [moverDim, setMoverDim] = useState<DimKey>("line");
  const [trail, setTrail] = useState<DrillView[]>([]);

  /* Whole months against the same months last year is the page's ordinary
     view (twelve months loaded, the period picked out of them). Anything else,
     chosen dates or a different comparison, is loaded as exactly those dates. */
  const span: CustomSpan | null = useMemo(() => {
    if (range !== "custom" && cmpKind === "year") return null;
    const r = range === "custom" ? dates : presetRange(range, year, month);
    return { range: r, compare: cmpKind === "custom" ? cmpDates : comparisonFor(r, cmpKind, today) };
  }, [range, cmpKind, dates, cmpDates, year, month, today]);
  const cmp = useMemo(() => (span ? compareWording(cmpKind, span.compare) : LAST_YEAR), [span, cmpKind]);

  const { data, loading, error, comparing } = useSalesCube(year, month, span);

  function setUrl(next: { q?: string; year?: number; month?: number; channel?: SalesChannel; set?: Record<string, string | null> }) {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(next.set ?? {})) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    if (next.channel !== undefined) {
      if (next.channel === "all") p.delete("channel");
      else p.set("channel", next.channel);
    }
    if (next.q !== undefined) {
      if (next.q) p.set("q", next.q);
      else p.delete("q");
    }
    if (next.year !== undefined) p.set("year", String(next.year));
    if (next.month !== undefined) p.set("month", String(next.month));
    const qs = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }

  /* ── The page's own filters: channel, brand, months, search ─────────── */

  // Everything the route, the brand switch and the search box allow, all twelve months.
  const yearFacts = useMemo(() => {
    if (!data) return [] as Fact[];
    const q = search.trim().toLowerCase();
    const segment = channel === "all" ? null : CHANNEL_LABEL[channel];
    return data.facts.filter((f) => {
      if (segment && f.segment !== segment) return false;
      if (brand !== "all" && f.brand !== brand) return false;
      if (!q) return true;
      return (
        f.sku.toLowerCase().includes(q) ||
        f.line.toLowerCase().includes(q) ||
        f.fragrance.toLowerCase().includes(q) ||
        (data.skuName.get(f.sku) ?? "").toLowerCase().includes(q) ||
        (data.customerName.get(f.customer) ?? "").toLowerCase().includes(q)
      );
    });
  }, [data, channel, brand, search]);

  const rangeMonths = useMemo(() => {
    const all = data?.months ?? [];
    if (span) return all; // only the chosen dates were loaded
    if (range === "1") return all.slice(-1);
    if (range === "3") return all.slice(-3);
    if (range === "ytd") return all.filter((m) => m.startsWith(String(year)));
    return all;
  }, [data, range, year, span]);

  const facts = useMemo(() => {
    if (span || range === "12") return yearFacts;
    const keep = new Set(rangeMonths);
    return yearFacts.filter((f) => keep.has(f.month));
  }, [yearFacts, range, rangeMonths, span]);

  const t = useMemo(() => totals(facts), [facts]);
  const series = useMemo(() => monthly(yearFacts, data?.months ?? []), [yearFacts, data]);
  const cards = useMemo(
    () =>
      CARDS.filter((d) => distinct(facts, d) > 1).map((d) => {
        const rows = sortRows(breakdown(facts, d), "largest").filter((r) => r.rev > 0 || r.prior > 0);
        return { dim: d, rows, count: rows.filter((r) => r.rev > 0).length };
      }),
    [facts],
  );
  const movers = useMemo(() => {
    const rows = breakdown(facts, moverDim);
    return { up: sortRows(rows, "growing").slice(0, 5), down: sortRows(rows, "shrinking").slice(0, 5) };
  }, [facts, moverDim]);

  // The month matrix keeps its own shape: one row per product and month.
  const matrixRows = useMemo(() => {
    if (!data) return [];
    const acc = new Map<string, { month: string; productnum: string; display_name: string | null; fragrance: string | null; brand: string | null; revenue: number }>();
    for (const f of yearFacts) {
      if (f.prior) continue;
      const key = `${f.month}|${f.sku}`;
      let r = acc.get(key);
      if (!r) {
        acc.set(key, (r = { month: f.month, productnum: f.sku, display_name: data.skuName.get(f.sku) ?? f.sku, fragrance: f.fragrance === "No fragrance" ? null : f.fragrance, brand: f.brand, revenue: 0 }));
      }
      r.revenue += f.rev;
    }
    return [...acc.values()];
  }, [data, yearFacts]);

  const open = (view: DrillView) => setTrail([view]);
  // Changes whenever the filters change what the lists show, so they settle in again.
  const shownKey = [channel, brand, range, year, month, search.trim().toLowerCase(), comparing, span ? JSON.stringify(span) : ""].join("|");
  const periodLabel = span
    ? rangeLabel(span.range)
    : rangeMonths.length
    ? rangeMonths.length === 1
      ? monthLabel(rangeMonths[0], true)
      : `${monthLabel(rangeMonths[0])} ${rangeMonths[0].slice(0, 4)} to ${monthLabel(rangeMonths[rangeMonths.length - 1])} ${rangeMonths[rangeMonths.length - 1].slice(0, 4)}`
    : "";
  const scopeLabel = [channel === "all" ? "All sales" : CHANNEL_LABEL[channel], brand !== "all" ? labelOfBrand(brand) : "", periodLabel, search.trim() ? `"${search.trim()}"` : ""]
    .filter(Boolean)
    .join(" · ");

  const margin = t.rev > 0 ? (t.rev - t.cost) / t.rev : null;
  const priorMargin = t.prior > 0 ? (t.prior - t.priorCost) / t.prior : null;
  const aov = t.orders ? t.rev / t.orders : 0;
  const priorAov = t.priorOrders ? t.prior / t.priorOrders : 0;
  const first = loading && !data;

  const moversList = (title: string, sort: SortKey, rows: ReturnType<typeof sortRows>) => {
    return (
      <div className="flex min-w-0 flex-col">
        <div className="flex items-center justify-between px-5 pt-1">
          <h3 className={clsx("text-[11px] font-semibold uppercase tracking-wider", sort === "growing" ? "text-emerald-700" : "text-red-600")}>{title}</h3>
          <button type="button" onClick={() => open({ filters: [], dim: moverDim, sort })} className="text-[11px] font-medium text-brand-600 hover:text-brand-700">
            See all
          </button>
        </div>
        {rows.length ? (
          <BreakdownList data={data!} dim={moverDim} rows={rows} total={t.rev} mode="change" onPick={(value) => open({ filters: [{ dim: moverDim, value }] })} />
        ) : (
          <p className="px-5 py-3 text-xs text-ink-muted">None.</p>
        )}
      </div>
    );
  };

  /* Period and comparison controls. Every change leaves valid dates behind:
     an end that passes the other one drags it along, and a period is held to
     MAX_MONTHS. A half-typed date is ignored until it is a real one. */
  const pickRange = (next: Range) => {
    if (next === "custom" && range !== "custom") {
      const r = presetRange(range as Exclude<Range, "custom">, year, month);
      const d = { from: r.from, to: r.to > today && r.from <= today ? today : r.to };
      setDates(d);
      setUrl({ set: { from: d.from, to: d.to } });
    } else if (next !== "custom") {
      setUrl({ set: { from: null, to: null } });
    }
    setRange(next);
  };
  const changeDate = (end: "from" | "to", value: string) => {
    if (!isDate(value)) return;
    const d = fitDates(end === "from" ? value : dates.from, end === "to" ? value : dates.to, end);
    setDates(d);
    setUrl({ set: { from: d.from, to: d.to } });
  };
  const pickCompare = (next: CompareKind) => {
    if (next === "custom") {
      // Start from the dates being compared right now, so only the change is typed.
      const d = span && cmpKind !== "custom" ? span.compare : cmpKind === "custom" ? cmpDates : comparisonFor(range === "custom" ? dates : presetRange(range, year, month), "year", today);
      setCmpDates(d);
      setUrl({ set: { cmp: null, cfrom: d.from, cto: d.to } });
    } else {
      setUrl({ set: { cmp: next === "prev" ? "prev" : null, cfrom: null, cto: null } });
    }
    setCmpKind(next);
  };
  const changeCompareDate = (end: "from" | "to", value: string) => {
    if (!isDate(value)) return;
    const d = fitDates(end === "from" ? value : cmpDates.from, end === "to" ? value : cmpDates.to, end);
    setCmpDates(d);
    setUrl({ set: { cfrom: d.from, cto: d.to } });
  };

  return (
    <CompareContext.Provider value={cmp}>
    <div className="space-y-4 px-4 py-4 md:px-8 md:py-5">
      <PageMeta
        title="Sales Analysis"
        description={
          channel === "all"
            ? "Every completed order, wholesale and D2C together. Click any figure to see what is behind it."
            : channel === "wholesale"
              ? "Completed orders from wholesale accounts. Click any figure to see what is behind it."
              : "Completed orders from the D2C storefronts. Click any figure to see what is behind it."
        }
      />

      {/* ── Toolbar ── */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] max-w-[400px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setUrl({ q: e.target.value });
            }}
            placeholder="Search product, SKU, fragrance, customer…"
            aria-label="Search sales"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>
        <Segmented
          label="Channel"
          value={channel}
          onChange={(c) => {
            setChannel(c);
            setUrl({ channel: c });
          }}
          options={(Object.keys(CHANNEL_LABEL) as SalesChannel[]).map((k) => ({ key: k, label: CHANNEL_LABEL[k] }))}
        />
        <Segmented label="Period" value={range} onChange={pickRange} options={(Object.keys(RANGE_LABEL) as Range[]).map((k) => ({ key: k, label: RANGE_LABEL[k] }))} />
        {range === "custom" ? (
          <>
            <input type="date" value={dates.from} max={today} aria-label="Period start date" onChange={(e) => changeDate("from", e.target.value)} className="glass-input px-3" />
            <span className="text-xs text-ink-muted">to</span>
            <input type="date" value={dates.to} aria-label="Period end date" onChange={(e) => changeDate("to", e.target.value)} className="glass-input px-3" />
          </>
        ) : (
          <>
        <span className="text-xs text-ink-muted">ending</span>
        <FilterSelect
          value={month}
          aria-label="End month"
          onChange={(e) => {
            setMonth(Number(e.target.value));
            setUrl({ month: Number(e.target.value) });
          }}
          className="glass-input px-3"
        >
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {new Date(2000, i, 1).toLocaleString("en-US", { month: "long" })}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          value={year}
          aria-label="End year"
          onChange={(e) => {
            setYear(Number(e.target.value));
            setUrl({ year: Number(e.target.value) });
          }}
          className="glass-input px-3"
        >
          {Array.from({ length: 6 }, (_, i) => now.getFullYear() - i).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </FilterSelect>
          </>
        )}
        <span className="text-xs text-ink-muted">compared with</span>
        <FilterSelect value={cmpKind} aria-label="Compared with" onChange={(e) => pickCompare(e.target.value as CompareKind)} className="glass-input px-3">
          {(Object.keys(COMPARE_LABEL) as CompareKind[]).map((k) => (
            <option key={k} value={k}>
              {k === "year" && range !== "custom" ? "Same months last year" : COMPARE_LABEL[k]}
            </option>
          ))}
        </FilterSelect>
        {cmpKind === "custom" ? (
          <>
            <input type="date" value={cmpDates.from} max={today} aria-label="Comparison start date" onChange={(e) => changeCompareDate("from", e.target.value)} className="glass-input px-3" />
            <span className="text-xs text-ink-muted">to</span>
            <input type="date" value={cmpDates.to} aria-label="Comparison end date" onChange={(e) => changeCompareDate("to", e.target.value)} className="glass-input px-3" />
          </>
        ) : span ? (
          <span className="text-xs text-ink-muted">{rangeLabel(span.compare)}</span>
        ) : null}
        <span className="ml-auto text-xs text-ink-muted">
          {loading && data ? "Updating…" : data && !comparing ? "Loading the comparison…" : periodLabel}
        </span>
      </div>

      <div className={clsx("sales-progress -my-1 transition-opacity duration-200", data && (loading || !comparing) ? "opacity-100" : "opacity-0")} aria-hidden="true" />

      {error && <div className="glass-card px-4 py-3 text-sm text-red-700">{error}</div>}

      {first ? (
        <Loading />
      ) : !data ? null : (
        <div className={clsx("space-y-4 transition-opacity duration-300", loading && "opacity-50")}>
          {/* ── Headline figures ── */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
            <Kpi label="Revenue" value={<Num value={t.rev} format={money} />} delta={<Delta now={t.rev} before={t.prior} />} sub={t.prior ? `${money(t.prior)} ${cmp.short}` : `No sales ${cmp.span}`} onClick={() => open({ filters: [] })} />
            <Kpi label="Orders" value={<Num value={t.orders} format={wholeNumber} />} delta={<Delta now={t.orders} before={t.priorOrders} format={wholeNumber} />} sub={`${t.priorOrders.toLocaleString()} ${cmp.short}`} onClick={() => open({ filters: [], dim: "source" })} />
            <Kpi label="Average order" value={<Num value={aov} format={money} />} delta={<Delta now={aov} before={priorAov} />} sub={`${money(priorAov)} ${cmp.short}`} onClick={() => open({ filters: [], dim: "type" })} />
            <Kpi
              label="Customers"
              value={<Num value={t.customers} format={wholeNumber} />}
              delta={<Delta now={t.customers} before={t.priorCustomers} format={wholeNumber} />}
              sub={`${t.newCustomers.toLocaleString()} new, ${t.lostCustomers.toLocaleString()} not back`}
              onClick={() => open({ filters: [], dim: "customer" })}
            />
            <Kpi label="Units" value={<Num value={t.units} format={wholeNumber} />} delta={<Delta now={t.units} before={t.priorUnits} format={wholeNumber} />} sub={t.units ? `${money(t.rev / t.units)} a unit` : ""} onClick={() => open({ filters: [], dim: "sku" })} />
            <Kpi
              label="Margin"
              value={margin === null ? "n/a" : <Num value={margin * 100} format={percent1} />}
              delta={margin !== null && priorMargin !== null ? <Points now={margin} before={priorMargin} /> : null}
              sub={`${money(t.rev - t.cost)} after product cost`}
              onClick={() => open({ filters: [], dim: "line" })}
            />
          </div>

          {facts.length === 0 ? (
            <div className="glass-card px-6 py-14 text-center">
              <p className="text-sm font-medium text-ink">No sales match these filters.</p>
              <p className="mt-1 text-xs text-ink-muted">Clear the search, pick a longer period, or switch the brand at the top of the page.</p>
            </div>
          ) : (
            <>
              {/* ── The year's run, and what changed ── */}
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                <section className="glass-card p-5 xl:col-span-2">
                  <CardHead title="Revenue by month" note="Click a month to open it" />
                  <TrendBars series={series} picked={!span && range === "1" ? rangeMonths[0] : null} onPick={(m) => open({ filters: [{ dim: "month", value: m }] })} />
                </section>

                <section className="glass-card flex flex-col pb-2 pt-5">
                  <div className="px-5">
                    <CardHead title={`What changed against ${cmp.short}`} />
                    <div className="-mt-1 mb-2 flex flex-wrap gap-1.5">
                      {MOVER_DIMS.filter((d) => distinct(facts, d) > 1).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setMoverDim(d)}
                          className={clsx("rounded-full px-2.5 py-1 text-[11px] font-medium transition", d === moverDim ? "bg-brand-600 text-white" : "bg-brand-50 text-ink-secondary hover:bg-brand-100")}
                        >
                          {DIM_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!comparing ? (
                    <p className="px-5 py-6 text-xs text-ink-muted">Loading the comparison…</p>
                  ) : movers.up.length + movers.down.length === 0 ? (
                    <p className="px-5 py-6 text-xs text-ink-muted">Nothing to compare: no sales {cmp.span}.</p>
                  ) : (
                    <div key={`${shownKey}|${moverDim}`} className="sales-settle grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                      {moversList("Growing", "growing", movers.up)}
                      {moversList("Shrinking", "shrinking", movers.down)}
                    </div>
                  )}
                </section>
              </div>

              {/* ── The same revenue, cut every way the orders allow ── */}
              <div key={shownKey} className="sales-settle grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {cards.map(({ dim, rows, count }) => (
                  <section key={dim} className="glass-card flex flex-col pb-1 pt-5">
                    <div className="px-5">
                      <CardHead title={`By ${DIM_LABEL[dim].toLowerCase()}`} note={`${count.toLocaleString()} ${DIM_PLURAL[dim]}`} />
                    </div>
                    <BreakdownList data={data} dim={dim} rows={rows.slice(0, CARD_ROWS)} total={t.rev} onPick={(value) => open({ filters: [{ dim, value }] })} />
                    <button
                      type="button"
                      onClick={() => open({ filters: [], dim })}
                      className="mt-auto inline-flex items-center gap-1 px-5 py-2.5 text-left text-xs font-medium text-brand-600 hover:text-brand-700"
                    >
                      {rows.length > CARD_ROWS ? `See all ${rows.length.toLocaleString()}` : "Open"} <ArrowUpRight size={12} />
                    </button>
                  </section>
                ))}
              </div>

              {/* ── Month by month: the twelve-month table, when twelve months are loaded ── */}
              {!span && (
              <section className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[15px] font-semibold tracking-tight text-ink">Month by month, twelve months ending {monthLabel(data.months[data.months.length - 1], true)}</h2>
                  <Segmented
                    label="Rows"
                    value={mode}
                    onChange={setMode}
                    options={[
                      { key: "products", label: "Top 15 products" },
                      { key: "fragrances", label: "Fragrances" },
                    ]}
                  />
                </div>
                <Trailing12MonthMatrix rows={matrixRows} mode={mode} endYear={year} endMonth={month} />
              </section>
              )}
            </>
          )}
        </div>
      )}

      {data && <SalesDrawer data={data} facts={facts} scopeLabel={scopeLabel} trail={trail} setTrail={setTrail} />}
    </div>
    </CompareContext.Provider>
  );
}

const labelOfBrand = (b: string) => (b === "NI" ? "Natural Inspirations" : b === "Sassy" ? "Sassy + Co" : b);

function CardHead({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
      {note && <span className="shrink-0 text-[11px] text-ink-muted">{note}</span>}
    </div>
  );
}

function Kpi({ label, value, delta, sub, onClick }: { label: string; value: React.ReactNode; delta?: React.ReactNode; sub?: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="glass-card group px-4 py-3 text-left">
      <span className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-ink-muted">
        {label}
        <ArrowUpRight size={13} className="text-ink-subtle opacity-0 transition group-hover:opacity-100" />
      </span>
      <span className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums tracking-tight text-ink">{value}</span>
        <span className="text-xs">{delta}</span>
      </span>
      {sub && <span className="mt-0.5 block truncate text-[11px] text-ink-muted">{sub}</span>}
    </button>
  );
}

const SK_KPIS = ["Revenue", "Orders", "Average order", "Customers", "Units", "Margin"];
const SK_BARS = [46, 58, 52, 70, 64, 82, 74, 90, 68, 78, 60, 40];
const SK_ROWS = ["72%", "58%", "66%", "48%", "61%", "42%"];
const sk = (i: number) => ({ "--sk-i": i }) as React.CSSProperties;

/** The page's own shape while the first figures load: same cards, same places. */
function Loading() {
  const list = (rows: number, at: number) => (
    <div className="space-y-3.5">
      {SK_ROWS.slice(0, rows).map((w, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <span className="sk h-3" style={{ ...sk(at + i), width: w }} />
            <span className="sk h-1" style={{ ...sk(at + i), width: `${100 - i * 13}%` }} />
          </div>
          <span className="sk h-3 w-14 shrink-0" style={sk(at + i)} />
        </div>
      ))}
    </div>
  );
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">Loading sales…</span>
      <div aria-hidden className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
          {SK_KPIS.map((label, i) => (
            <div key={label} className="glass-card px-4 py-3">
              <span className="block text-[11px] font-medium uppercase tracking-wider text-ink-subtle">{label}</span>
              <span className="sk mt-2 h-7 w-28" style={sk(i)} />
              <span className="sk mt-2 h-2.5 w-20" style={sk(i)} />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <section className="glass-card p-5 xl:col-span-2">
            <span className="block text-sm font-semibold text-ink-subtle">Revenue by month</span>
            <div className="mt-4 flex h-56 items-end gap-2 border-b border-brand-100 px-1">
              {SK_BARS.map((h, i) => (
                <span key={i} className="flex h-full min-w-0 flex-1 items-end justify-center gap-[3px]">
                  <span className="sk sk-bar w-[38%] max-w-5 rounded-b-none opacity-60" style={{ ...sk(i), height: `${h * 0.8}%` }} />
                  <span className="sk sk-bar w-[38%] max-w-5 rounded-b-none" style={{ ...sk(i + 1), height: `${h}%` }} />
                </span>
              ))}
            </div>
          </section>
          <section className="glass-card p-5">
            <span className="mb-5 block text-sm font-semibold text-ink-subtle">What changed against last year</span>
            {list(6, 4)}
          </section>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, c) => (
            <section key={c} className="glass-card p-5">
              <span className="sk mb-5 h-3.5 w-28" style={sk(8 + c)} />
              {list(5, 8 + c)}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

