/**
 * The Sales pages' arithmetic. The server sends every sales line of a window
 * (lib/salesCube.ts); this turns it into flat facts and answers any cut of
 * them: totals, a breakdown by one dimension, the month-by-month run, the
 * orders behind a number. Everything the page and the drill-down drawer show
 * comes from these few functions, so the two can never disagree.
 *
 * The comparison period's lines are kept in the same list with their month
 * moved forward to line up with the period on screen (a year, by default), so
 * one filter narrows the period and its comparison together.
 */
import type { SalesCube } from "@/lib/salesCube";
import { productRowKey } from "../constants";

export type DimKey =
  | "segment"
  | "brand"
  | "line"
  | "fragrance"
  | "sku"
  | "customer"
  | "state"
  | "type"
  | "agency"
  | "rep"
  | "source"
  | "month";

export const DIM_LABEL: Record<DimKey, string> = {
  segment: "Channel",
  brand: "Brand",
  line: "Product line",
  fragrance: "Fragrance",
  sku: "Product",
  customer: "Customer",
  state: "State",
  type: "Account type",
  agency: "Rep agency",
  rep: "Rep",
  source: "Order source",
  month: "Month",
};

export const DIM_PLURAL: Record<DimKey, string> = {
  segment: "channels",
  brand: "brands",
  line: "product lines",
  fragrance: "fragrances",
  sku: "products",
  customer: "customers",
  state: "states",
  type: "account types",
  agency: "rep agencies",
  rep: "reps",
  source: "order sources",
  month: "months",
};

/** The order the drawer offers breakdowns in. */
export const DIM_ORDER: DimKey[] = ["line", "sku", "fragrance", "customer", "state", "type", "agency", "rep", "source", "segment", "brand", "month"];

export type Fact = {
  /** 0 = the period on screen, 1 = the period it is compared with (by default the same months a year earlier). */
  prior: 0 | 1;
  orderId: number;
  orderNum: string;
  date: string;
  units: number;
  rev: number;
  cost: number;
} & Record<DimKey, string>;

export type Filter = { dim: DimKey; value: string };

export type Dataset = {
  facts: Fact[];
  /** The twelve month keys on screen ("2026-11-01"), oldest first. */
  months: string[];
  customerName: Map<string, string>;
  /** The catalog name, shared by a product across its fragrances. */
  skuName: Map<string, string>;
  /** The name with its fragrance, so one line's products can be told apart. */
  skuLabel: Map<string, string>;
  loadedAt: string | null;
};

const BRAND_NAME: Record<string, string> = { NI: "Natural Inspirations", Sassy: "Sassy + Co" };

export function labelOf(data: Dataset, dim: DimKey, value: string): string {
  if (dim === "customer") return data.customerName.get(value) ?? "Unknown";
  if (dim === "sku") return data.skuLabel.get(value) ?? value;
  if (dim === "brand") return BRAND_NAME[value] ?? value;
  if (dim === "month") return monthLabel(value, true);
  return value;
}

export function monthLabel(key: string, long = false): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", long ? { month: "long", year: "numeric" } : { month: "short" });
}

const shiftYear = (monthKey: string, by: number) => `${Number(monthKey.slice(0, 4)) + by}${monthKey.slice(4)}`;

/** A first-of-month key moved by a number of months. */
export function addMonths(monthKey: string, by: number): string {
  const d = new Date(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)) - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

/** Inclusive yyyy-mm-dd dates. */
export type DateRange = { from: string; to: string };

/** How the comparison is worded: "$5,000 {short}", "no sales {span}". */
export type Compare = { short: string; span: string };
export const LAST_YEAR: Compare = { short: "last year", span: "in the same months last year" };

export type DatasetOptions = {
  /** Keep only the period's lines on these dates, and the comparison's on those. Without them, whole months against the same months a year earlier. */
  range?: DateRange;
  compare?: DateRange;
  /** Months to move a comparison line forward so it sits under its counterpart. Default 12. */
  shift?: number;
};

export function buildDataset(current: SalesCube | SalesCube[], prior: SalesCube | SalesCube[] | null, months: string[], opts: DatasetOptions = {}): Dataset {
  const cur = Array.isArray(current) ? current : [current];
  const pri = !prior ? [] : Array.isArray(prior) ? prior : [prior];
  const shift = opts.shift ?? 12;
  const data: Dataset = { facts: [], months, customerName: new Map(), skuName: new Map(), skuLabel: new Map(), loadedAt: cur[0]?.loadedAt ?? null };
  const today = new Date().toLocaleDateString("en-CA");
  const add = (cube: SalesCube, isPrior: 0 | 1) => {
    const products = cube.products.map((p) => ({
      sku: p.num,
      line: productRowKey({ productnum: p.num, brand: p.brand, display_name: p.name }),
      fragrance: p.fragrance?.trim() || "No fragrance",
      brand: p.brand ?? "Unbranded",
    }));
    for (const p of cube.products) {
      if (isPrior && data.skuName.has(p.num)) continue;
      const scent = p.fragrance?.trim();
      data.skuName.set(p.num, p.name);
      data.skuLabel.set(p.num, scent && !p.name.toLowerCase().includes(scent.toLowerCase()) ? p.name + ", " + scent : p.name);
    }
    for (const [key, name] of cube.customers) if (!isPrior || !data.customerName.has(key)) data.customerName.set(key, name);
    const L = cube.lines;
    for (let i = 0; i < L.length; i += 5) {
      const o = cube.orders[L[i]];
      if (opts.range) {
        // Chosen dates: the caller has already matched the comparison's length to the period's.
        const keep = isPrior ? opts.compare : opts.range;
        if (!keep || o[2] < keep.from || o[2] > keep.to) continue;
      } else if (isPrior && shiftYear(o[2], 1) > today) {
        // A month still in progress is compared with last year only up to the
        // same day, or the part-month would always look like a fall.
        continue;
      }
      const p = products[L[i + 1]];
      const month = `${o[2].slice(0, 7)}-01`;
      data.facts.push({
        prior: isPrior,
        orderId: o[0],
        orderNum: o[1],
        date: o[2],
        month: isPrior ? addMonths(month, shift) : month,
        customer: cube.customers[o[3]][0],
        state: cube.states[o[4]],
        agency: cube.agencies[o[5]],
        rep: cube.reps[o[6]],
        source: cube.sources[o[7]],
        type: cube.types[o[8]],
        segment: o[9] ? "D2C" : "Wholesale",
        sku: p.sku,
        line: p.line,
        fragrance: p.fragrance,
        brand: p.brand,
        units: L[i + 2],
        rev: L[i + 3],
        cost: L[i + 4],
      });
    }
  };
  for (const cube of cur) add(cube, 0);
  for (const cube of pri) add(cube, 1);
  return data;
}

export function applyFilters(facts: Fact[], filters: Filter[]): Fact[] {
  if (!filters.length) return facts;
  return facts.filter((f) => filters.every((x) => f[x.dim] === x.value));
}

export type Totals = {
  rev: number;
  prior: number;
  units: number;
  priorUnits: number;
  cost: number;
  priorCost: number;
  orders: number;
  priorOrders: number;
  customers: number;
  priorCustomers: number;
  /** Customers who bought this period and not in the same months last year, and the reverse. */
  newCustomers: number;
  lostCustomers: number;
};

export function totals(facts: Fact[]): Totals {
  const t: Totals = { rev: 0, prior: 0, units: 0, priorUnits: 0, cost: 0, priorCost: 0, orders: 0, priorOrders: 0, customers: 0, priorCustomers: 0, newCustomers: 0, lostCustomers: 0 };
  const orders = [new Set<number>(), new Set<number>()];
  const customers = [new Set<string>(), new Set<string>()];
  for (const f of facts) {
    if (f.prior) {
      t.prior += f.rev;
      t.priorUnits += f.units;
      t.priorCost += f.cost;
    } else {
      t.rev += f.rev;
      t.units += f.units;
      t.cost += f.cost;
    }
    orders[f.prior].add(f.orderId);
    customers[f.prior].add(f.customer);
  }
  t.orders = orders[0].size;
  t.priorOrders = orders[1].size;
  t.customers = customers[0].size;
  t.priorCustomers = customers[1].size;
  for (const c of customers[0]) if (!customers[1].has(c)) t.newCustomers++;
  for (const c of customers[1]) if (!customers[0].has(c)) t.lostCustomers++;
  return t;
}

export type BreakdownRow = { key: string; rev: number; prior: number; units: number; cost: number; orders: number };

export function breakdown(facts: Fact[], dim: DimKey): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow & { seen: Set<number> }>();
  for (const f of facts) {
    const key = f[dim];
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { key, rev: 0, prior: 0, units: 0, cost: 0, orders: 0, seen: new Set() }));
    if (f.prior) r.prior += f.rev;
    else {
      r.rev += f.rev;
      r.units += f.units;
      r.cost += f.cost;
      r.seen.add(f.orderId);
    }
  }
  return [...rows.values()].map(({ seen, ...r }) => ({ ...r, orders: seen.size }));
}

export type SortKey = "largest" | "growing" | "shrinking";

export function sortRows(rows: BreakdownRow[], sort: SortKey): BreakdownRow[] {
  const change = (r: BreakdownRow) => r.rev - r.prior;
  if (sort === "growing") return rows.filter((r) => change(r) > 0).sort((a, b) => change(b) - change(a));
  if (sort === "shrinking") return rows.filter((r) => change(r) < 0).sort((a, b) => change(a) - change(b));
  return [...rows].sort((a, b) => b.rev - a.rev || b.prior - a.prior);
}

export function monthly(facts: Fact[], months: string[]): { month: string; rev: number; prior: number }[] {
  const at = new Map(months.map((m, i) => [m, i]));
  const out = months.map((month) => ({ month, rev: 0, prior: 0 }));
  for (const f of facts) {
    const i = at.get(f.month);
    if (i === undefined) continue;
    if (f.prior) out[i].prior += f.rev;
    else out[i].rev += f.rev;
  }
  return out;
}

export type OrderRow = { id: number; num: string; date: string; customer: string; rev: number; units: number; cost: number; lines: number };

/** This period's orders behind a set of facts, newest first. Amounts cover only the lines in the set. */
export function orderRows(facts: Fact[]): OrderRow[] {
  const rows = new Map<number, OrderRow>();
  for (const f of facts) {
    if (f.prior) continue;
    let r = rows.get(f.orderId);
    if (!r) rows.set(f.orderId, (r = { id: f.orderId, num: f.orderNum, date: f.date, customer: f.customer, rev: 0, units: 0, cost: 0, lines: 0 }));
    r.rev += f.rev;
    r.units += f.units;
    r.cost += f.cost;
    r.lines++;
  }
  return [...rows.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
}

/** How many different values a dimension takes, so one-value cuts can be hidden. */
export function distinct(facts: Fact[], dim: DimKey, stopAt = 2): number {
  const seen = new Set<string>();
  for (const f of facts) {
    seen.add(f[dim]);
    if (seen.size >= stopAt) break;
  }
  return seen.size;
}

export const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

export function moneyShort(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(2)}M`;
  if (a >= 10_000) return `${sign}$${Math.round(a / 1000)}K`;
  if (a >= 1_000) return `${sign}$${(a / 1000).toFixed(1)}K`;
  return `${sign}$${Math.round(a)}`;
}

/** Lines of a scope as a spreadsheet-ready CSV. */
export function toCsv(data: Dataset, facts: Fact[]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ["Date", "Order", "Customer", "Channel", "State", "Account type", "Rep agency", "Rep", "Order source", "Brand", "Product line", "SKU", "Product", "Fragrance", "Units", "Revenue", "Cost"];
  const rows = facts
    .filter((f) => !f.prior)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.orderId - b.orderId))
    .map((f) =>
      [f.date, f.orderNum, labelOf(data, "customer", f.customer), f.segment, f.state, f.type, f.agency, f.rep, f.source, labelOf(data, "brand", f.brand), f.line, f.sku, labelOf(data, "sku", f.sku), f.fragrance, f.units, f.rev.toFixed(2), f.cost.toFixed(2)]
        .map(cell)
        .join(","),
    );
  return [head.join(","), ...rows].join("\r\n");
}
