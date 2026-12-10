/**
 * Every completed sales line in a window of months, packed small enough to
 * send to the browser, so the Sales pages can cut the same numbers by product,
 * customer, state, rep, account type and order, and drill from the total down
 * to one line of one order without another round trip.
 *
 * The business rules are the ones sales_by_product_month_channel and the
 * dashboard use, so totals reconcile with both:
 *   revenue = line-item totalprice, SUBTOTAL / SHIPPING lines left out
 *   D2C     = the three storefront customer ids, everything else Wholesale
 *   product = must exist in inventory_products (brand, fragrance, name)
 *   date    = datecompleted (open orders are not sales yet)
 *
 * Server only. Reads through the service role; the route checks the caller.
 */
import { supabaseServer } from "@/lib/supabaseServer";

export const D2C_IDS = new Set(["12345", "12483", "13704"]);
const PAGE = 1000;
const PARALLEL = 10;

export type CubeProduct = { num: string; name: string; fragrance: string | null; brand: string | null };

export type SalesCube = {
  /** First day of the first month, and of the month after the last. */
  from: string;
  until: string;
  loadedAt: string;
  products: CubeProduct[];
  /** Customer key and name. D2C shoppers are keyed by name: they share three account ids. */
  customers: [key: string, name: string][];
  states: string[];
  agencies: string[];
  reps: string[];
  sources: string[];
  types: string[];
  /** id, order number, date, then indexes into the lists above, then 1 for D2C. */
  orders: [id: number, num: string, date: string, customer: number, state: number, agency: number, rep: number, source: number, type: number, d2c: 0 | 1][];
  /** Five numbers per line: order index, product index, units, revenue, cost. */
  lines: number[];
};

type OrderRow = {
  id: number;
  num: string | null;
  datecompleted: string;
  customerid: string | null;
  billtoname: string | null;
  billtostate: string | null;
  shiptostate: string | null;
  channel: string | null;
  customfields: unknown;
};
type ItemRow = {
  soid: number;
  productnum: string | null;
  description: string | null;
  qtyfulfilled: number | null;
  qtyordered: number | null;
  totalprice: number | null;
  totalcost: number | null;
};

/**
 * Tidy a hand-typed Fishbowl label: "SALES PRODUCers" → "Sales Producers".
 * Blank, "None" and bare codes ("190") become `blank`.
 */
export function tidy(v: unknown, blank: string): string {
  const s = String(v ?? "").trim().replace(/\s+/g, " ");
  if (!s || /^(none|n\/a|null|\d+)$/i.test(s)) return blank;
  return s
    .toLowerCase()
    .replace(/(^|[\s/&-])([a-z])/g, (_, a, b) => a + b.toUpperCase())
    .replace(/\bPpp\b/, "PPP");
}

const SOURCE_NAME: Record<string, string> = { LFHI: "LFHI", MT: "MarketTime", MARKETTIME: "MarketTime" };
const sourceName = (v: unknown) => SOURCE_NAME[String(v ?? "").trim().toUpperCase()] ?? tidy(v, "Not set");
/** Agencies are known by their capitals (GMA, NI HOUSE), so they keep them. */
const agencyName = (v: unknown) => {
  const s = tidy(v, "");
  return s ? s.toUpperCase() : "No agency";
};
const repName = (v: unknown) => tidy(v, "No rep assigned").replace(/^Not? Rep Assigned$/i, "No rep assigned");

/** Fishbowl custom fields by name. Stored as JSON text keyed by field id. */
export function customFields(raw: unknown): Record<string, string> {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const out: Record<string, string> = {};
  if (obj && typeof obj === "object") {
    for (const f of Object.values(obj as Record<string, { name?: string; value?: unknown }>)) {
      if (f?.name) out[f.name] = String(f.value ?? "").trim();
    }
  }
  return out;
}

async function inBatches<T>(jobs: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < jobs.length; i += PARALLEL) {
    out.push(...(await Promise.all(jobs.slice(i, i + PARALLEL).map((j) => j()))));
  }
  return out;
}

/** Every row of a filtered read: count first, then the pages side by side. */
export async function readAll<T>(
  table: string,
  columns: string,
  order: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter: (q: any) => any,
): Promise<T[]> {
  const head = await filter(supabaseServer.from(table).select(columns, { count: "exact", head: true }));
  if (head.error) throw new Error(`Couldn't read ${table}: ${head.error.message}`);
  const pages = Math.ceil((head.count ?? 0) / PAGE);
  const chunks = await inBatches(
    Array.from({ length: pages }, (_, p) => async () => {
      const { data, error } = await filter(supabaseServer.from(table).select(columns))
        .order(order, { ascending: true })
        .range(p * PAGE, p * PAGE + PAGE - 1);
      if (error) throw new Error(`Couldn't read ${table}: ${error.message}`);
      return (data ?? []) as T[];
    }),
  );
  return chunks.flat();
}

async function build(from: string, until: string): Promise<SalesCube> {
  const [orders, products] = await Promise.all([
    readAll<OrderRow>(
      "sales_orders_current",
      "id, num, datecompleted, customerid, billtoname, billtostate, shiptostate, channel, customfields",
      "id",
      (q) => q.gte("datecompleted", from).lt("datecompleted", until),
    ),
    readAll<{ part: string; display_name: string | null; fragrance: string | null; brand: string | null }>(
      "inventory_products",
      "part, display_name, fragrance, brand",
      "part",
      (q) => q,
    ),
  ]);

  const cube: SalesCube = {
    from,
    until,
    loadedAt: new Date().toISOString(),
    products: [],
    customers: [],
    states: [],
    agencies: [],
    reps: [],
    sources: [],
    types: [],
    orders: [],
    lines: [],
  };
  if (!orders.length) return cube;

  // Line items carry no date, so they are read by the window's span of order
  // ids and matched to its orders here.
  let lo = Infinity;
  let hi = -Infinity;
  for (const o of orders) {
    if (o.id < lo) lo = o.id;
    if (o.id > hi) hi = o.id;
  }
  const items = await readAll<ItemRow>(
    "so_items_current",
    "soid, productnum, description, qtyfulfilled, qtyordered, totalprice, totalcost",
    "pk",
    (q) => q.gte("soid", lo).lte("soid", hi),
  );

  const index = (list: string[], seen: Map<string, number>, v: string) => {
    let i = seen.get(v);
    if (i === undefined) {
      i = list.length;
      list.push(v);
      seen.set(v, i);
    }
    return i;
  };
  const seen = { state: new Map<string, number>(), agency: new Map<string, number>(), rep: new Map<string, number>(), source: new Map<string, number>(), type: new Map<string, number>() };
  const customerAt = new Map<string, number>();
  const orderAt = new Map<number, number>();

  // Oldest first, so a customer's name ends up as the one on their latest order.
  orders.sort((a, b) => (a.datecompleted < b.datecompleted ? -1 : a.datecompleted > b.datecompleted ? 1 : a.id - b.id));
  for (const o of orders) {
    const d2c = D2C_IDS.has(o.customerid ?? "");
    const name = (o.billtoname ?? "").trim() || "Unknown";
    const key = d2c ? `d2c:${name.toLowerCase()}` : `c:${o.customerid ?? name.toLowerCase()}`;
    let c = customerAt.get(key);
    if (c === undefined) {
      c = cube.customers.length;
      cube.customers.push([key, name]);
      customerAt.set(key, c);
    } else {
      cube.customers[c][1] = name;
    }
    // Storefront orders carry order numbers in the rep fields, not reps.
    const cf = d2c ? {} : customFields(o.customfields);
    orderAt.set(o.id, cube.orders.length);
    cube.orders.push([
      o.id,
      o.num ?? String(o.id),
      String(o.datecompleted).slice(0, 10),
      c,
      index(cube.states, seen.state, tidy(o.shiptostate || o.billtostate, "Unknown")),
      index(cube.agencies, seen.agency, d2c ? "Storefront" : agencyName(cf["Order Agency"] || cf["Territory Agency"])),
      index(cube.reps, seen.rep, d2c ? "Storefront" : repName(cf["Order Rep"] || cf["Territory Sales Rep Name"])),
      index(cube.sources, seen.source, d2c ? "Storefront" : sourceName(cf["Order Source"])),
      index(cube.types, seen.type, d2c ? "Storefront" : tidy(o.channel, "Not set")),
      d2c ? 1 : 0,
    ]);
  }

  const productBy = new Map(products.map((p) => [p.part, p]));
  const productAt = new Map<string, number>();
  const round = (n: number | null) => Math.round((Number(n) || 0) * 100) / 100;
  for (const it of items) {
    const oi = orderAt.get(it.soid);
    if (oi === undefined || !it.productnum) continue;
    const p = productBy.get(it.productnum);
    if (!p) continue;
    if (/^(SUBTOTAL|SHIPPING)$/i.test(it.productnum) || /^(SUBTOTAL|SHIPPING)$/i.test(it.description ?? "")) continue;
    let pi = productAt.get(it.productnum);
    if (pi === undefined) {
      pi = cube.products.length;
      cube.products.push({ num: p.part, name: p.display_name?.trim() || p.part, fragrance: p.fragrance, brand: p.brand });
      productAt.set(it.productnum, pi);
    }
    cube.lines.push(oi, pi, Number(it.qtyfulfilled ?? it.qtyordered ?? 0) || 0, round(it.totalprice), round(it.totalcost));
  }
  return cube;
}

/* Sales land three times a day, so a few minutes of memory is safe and keeps
   the three Sales pages from each reading the whole window again. */
const CACHE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; cube: Promise<SalesCube> }>();

/** `from` and `until` are first-of-month dates; `until` is not included. */
export function loadSalesCube(from: string, until: string): Promise<SalesCube> {
  const key = `${from}|${until}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.cube;
  const cube = build(from, until);
  cache.set(key, { at: Date.now(), cube });
  cube.catch(() => cache.delete(key));
  for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
  return cube;
}

/* ── One order in full ────────────────────────────────────────────────── */

export type SalesOrderDetail = {
  id: number;
  num: string;
  status: string | null;
  customerPo: string | null;
  dateCreated: string | null;
  dateIssued: string | null;
  dateCompleted: string | null;
  orderTotal: number | null;
  billTo: { name: string | null; address: string | null; city: string | null; state: string | null; zip: string | null };
  shipTo: { name: string | null; address: string | null; city: string | null; state: string | null; zip: string | null };
  contact: string | null;
  email: string | null;
  phone: string | null;
  fields: Record<string, string>;
  lines: { line: number | null; sku: string | null; description: string | null; ordered: number | null; fulfilled: number | null; price: number | null; cost: number | null; type: string | null }[];
};

export async function loadSalesOrder(id: number): Promise<SalesOrderDetail | null> {
  const [{ data: o, error }, { data: lines, error: lineError }] = await Promise.all([
    supabaseServer.from("sales_orders_current").select("*").eq("id", id).limit(1).maybeSingle(),
    supabaseServer
      .from("so_items_current")
      .select("solineitem, productnum, description, qtyordered, qtyfulfilled, totalprice, totalcost, typename")
      .eq("soid", id)
      .order("solineitem", { ascending: true })
      .limit(1000),
  ]);
  if (error || lineError) throw new Error(`Couldn't read the order: ${(error ?? lineError)!.message}`);
  if (!o) return null;
  const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  return {
    id: o.id as number,
    num: String(o.num ?? o.id),
    status: s(o.status),
    customerPo: s(o.customerpo),
    dateCreated: s(o.datecreated),
    dateIssued: s(o.dateissued),
    dateCompleted: s(o.datecompleted),
    orderTotal: o.totalprice === null ? null : Number(o.totalprice),
    billTo: { name: s(o.billtoname), address: s(o.billtoaddress), city: s(o.billtocity), state: s(o.billtostate), zip: s(o.billtozip) },
    shipTo: { name: s(o.shiptoname), address: s(o.shiptoaddress), city: s(o.shiptocity), state: s(o.shiptostate), zip: s(o.shiptozip) },
    contact: s(o.customercontact),
    email: s(o.email),
    phone: s(o.phone),
    fields: customFields(o.customfields),
    lines: (lines ?? []).map((l) => ({
      line: l.solineitem,
      sku: l.productnum,
      description: l.description,
      ordered: l.qtyordered,
      fulfilled: l.qtyfulfilled,
      price: l.totalprice === null ? null : Number(l.totalprice),
      cost: l.totalcost === null ? null : Number(l.totalcost),
      type: l.typename,
    })),
  };
}
