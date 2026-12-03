import type { CatalogColumn, CatalogDataset, QuerySpec } from "@/lib/assistant/dataCatalog";
import { parseGroupKey, type Bucket } from "./dates";
import { labelFor, metricKeys } from "./shape";
import type { ChartKind, Widget } from "./types";

/* The tile editor's rules: how a tile's query is reshaped when someone picks a
   different "Show as", data set or shelf, so every combination the editor can
   produce is one the report runner accepts (lib/reports/run normalizeWidgets)
   and starts out inside the house rules (lib/reports/rules). Client-safe. */

export type ShowAs = "kpi" | ChartKind | "pivot" | "table";

export const SHOW_AS: { key: ShowAs; label: string }[] = [
  { key: "kpi", label: "Number" },
  { key: "bar", label: "Bar" },
  { key: "stacked_bar", label: "Stacked bar" },
  { key: "line", label: "Line" },
  { key: "area", label: "Area" },
  { key: "pie", label: "Pie" },
  { key: "pivot", label: "Pivot" },
  { key: "table", label: "Table" },
];

/** Whether a data set has the columns a view needs (a pie needs a non-date
    category; a pivot two things to cross; any chart one thing to group by). */
export function canShowAs(ds: CatalogDataset, to: ShowAs): boolean {
  const g = groupable(ds);
  if (to === "kpi" || to === "table") return true;
  if (to === "pie") return g.some((c) => c.kind !== "date");
  if (to === "pivot") return g.length + (ds.dateColumn && !g.some((c) => c.name === ds.dateColumn) ? 1 : 0) >= 2;
  return g.length > 0;
}

export const showAsOf =(w: Widget): ShowAs => (w.type === "chart" ? (w.chart ?? "bar") : w.type);

/** Columns you can group by: dates (bucketed), categories and yes/no flags. */
export const groupable = (ds: CatalogDataset) => ds.columns.filter((c) => c.kind === "date" || c.kind === "category" || c.kind === "boolean");
export const numeric = (ds: CatalogDataset) => ds.columns.filter((c) => c.kind === "number");
export const filterable = (ds: CatalogDataset) => ds.columns.filter((c) => c.kind !== "json" && c.name !== ds.dateColumn);
export const listable = (ds: CatalogDataset) => ds.columns.filter((c) => c.kind !== "json");

export const kindOf = (ds: CatalogDataset, column: string): CatalogColumn["kind"] | null =>
  ds.columns.find((c) => c.name === column)?.kind ?? null;

/** The filters a data set must always carry (house rules sale-only / paid-only). */
export function requiredFilters(dataset: string): NonNullable<QuerySpec["filters"]> {
  if (dataset === "sales_by_product_month" || dataset === "sales_by_product_day") return [{ column: "typename", op: "eq", value: "Sale" }];
  if (dataset === "storefront_orders") return [{ column: "payment_status", op: "eq", value: "paid" }];
  return [];
}

const PREFERRED_CATEGORY = ["brand", "segment", "channel", "source", "store", "status", "display_name", "name", "rep_name", "sales_rep"];
const PREFERRED_MEASURES = ["revenue", "total", "totalprice", "sales_2026", "lifetime_revenue", "subtotal", "sales"];

export function defaultCategory(ds: CatalogDataset, not?: string): string | null {
  const cats = ds.columns.filter((c) => c.kind === "category" && c.name !== not);
  for (const p of PREFERRED_CATEGORY) if (cats.some((c) => c.name === p)) return p;
  return cats[0]?.name ?? null;
}

export function defaultMetric(ds: CatalogDataset): NonNullable<QuerySpec["metrics"]>[number] {
  const nums = numeric(ds);
  const col = PREFERRED_MEASURES.map((p) => nums.find((c) => c.name === p)).find(Boolean) ?? null;
  return col ? { fn: "sum", column: col.name } : { fn: "count" };
}

/** "<date>:month" for the data set's date column, when it has one. */
export const timeKey = (ds: CatalogDataset, bucket: Bucket = "month") => (ds.dateColumn ? `${ds.dateColumn}:${bucket}` : null);

const isTimeKey = (ds: CatalogDataset, key: string) => {
  const { column, bucket } = parseGroupKey(key);
  return !!bucket || kindOf(ds, column) === "date";
};

const newId = () => Math.random().toString(36).slice(2, 10);

/** A fresh tile on a data set: a monthly bar chart of its main measure (or a category bar if it has no dates). */
export function newTile(ds: CatalogDataset): Widget {
  const x = timeKey(ds) ?? defaultCategory(ds);
  const w: Widget = {
    id: newId(),
    type: "chart",
    chart: "bar",
    title: "",
    size: "half",
    query: { dataset: ds.name, filters: requiredFilters(ds.name), metrics: [defaultMetric(ds)], group_by: x ? [x] : [] },
  };
  return coerce(w, "bar", ds);
}

/** Point a tile at another data set, keeping its "Show as". */
export function switchDataset(w: Widget, ds: CatalogDataset): Widget {
  const fresh = newTile(ds);
  const to = canShowAs(ds, showAsOf(w)) ? showAsOf(w) : "table";
  return coerce({ ...fresh, id: w.id, title: w.title, note: w.note, size: w.size, format: undefined, type: w.type, chart: w.chart }, to, ds);
}

/** Reshape a tile's query so it fits `to`. */
export function coerce(w: Widget, to: ShowAs, ds: CatalogDataset): Widget {
  const q: QuerySpec = { ...w.query };
  const metrics = q.metrics?.length ? q.metrics : [defaultMetric(ds)];
  const groups = (q.group_by ?? []).filter((g) => ds.columns.some((c) => c.name === parseGroupKey(g).column));
  const times = groups.filter((g) => isTimeKey(ds, g));
  const cats = groups.filter((g) => !isTimeKey(ds, g));
  const t = times[0] ?? timeKey(ds);
  const out: Widget = { ...w };
  delete out.chart;
  delete out.compare_query;
  delete out.compare_label;

  if (to === "kpi") {
    out.type = "kpi";
    delete out.size;
    out.query = { dataset: q.dataset, filters: q.filters, metrics: [metrics[0]] };
    return out;
  }
  out.size = w.size ?? "half";

  if (to === "pivot") {
    // Any groupable column fills a slot the preferred picks leave empty.
    const spare = (not?: string | null) => {
      const c = groupable(ds).find((x) => x.name !== not && x.name !== ds.dateColumn && !not?.startsWith(`${x.name}:`));
      return c ? (c.kind === "date" ? `${c.name}:month` : c.name) : null;
    };
    const row = cats[0] ?? defaultCategory(ds) ?? spare();
    const col = t ?? defaultCategory(ds, row ?? undefined) ?? spare(row);
    out.type = "pivot";
    out.size = "full";
    out.query = { dataset: q.dataset, filters: q.filters, metrics: [metrics[0]], group_by: [row, col].filter((g): g is string => !!g) };
    return out;
  }

  if (to === "table") {
    out.type = "table";
    out.size = w.type === "table" ? out.size : "full";
    // Keep a grouped summary as a summary; anything else becomes one.
    const group_by = groups.length ? groups : [defaultCategory(ds) ?? t].filter((g): g is string => !!g);
    out.query = { dataset: q.dataset, filters: q.filters, metrics, group_by, limit: q.limit ?? 25, order_by: q.order_by, descending: q.descending };
    if (w.type === "table" && !w.query.group_by?.length && !w.query.metrics?.length) out.query = { ...w.query };
    return out;
  }

  // Charts
  out.type = "chart";
  out.chart = to;
  if (to === "pie") {
    const slice = cats[0] ?? defaultCategory(ds) ?? groupable(ds).find((c) => c.kind !== "date")?.name;
    out.query = { dataset: q.dataset, filters: q.filters, metrics: [metrics[0]], group_by: slice ? [slice] : [], limit: Math.min(q.limit ?? 6, 6) };
    return out;
  }
  if (to === "line" || to === "area") {
    // Time on the x axis; a category, if any, becomes the series.
    const x = t ?? groups[0];
    const series = cats.find((c) => c !== x);
    out.query = { dataset: q.dataset, filters: q.filters, metrics: series ? [metrics[0]] : metrics, group_by: [x, series].filter((g): g is string => !!g) };
    return out;
  }
  // bar / stacked bar: keep the x the person picked.
  const x = groups[0] ?? t ?? defaultCategory(ds);
  let series: string | undefined = groups[1];
  if (to === "stacked_bar" && !series) series = x && isTimeKey(ds, x) ? defaultCategory(ds) ?? undefined : t ?? undefined;
  const group_by = [x, series].filter((g): g is string => !!g);
  const categoryX = !!x && !isTimeKey(ds, x);
  out.query = {
    dataset: q.dataset,
    filters: q.filters,
    metrics: group_by.length > 1 ? [metrics[0]] : metrics,
    group_by,
    ...(categoryX ? { limit: q.limit ?? 10 } : {}),
  };
  return out;
}

/** Whether a table tile is a plain list of rows (vs a grouped summary). */
export const isList = (w: Widget) => w.type === "table" && !w.query.group_by?.length && !w.query.metrics?.length;

export function toList(w: Widget, ds: CatalogDataset): Widget {
  const preferred = listable(ds).filter((c) => c.kind !== "text" || /email|phone|number|num/.test(c.name));
  const columns = preferred.slice(0, 6).map((c) => c.name);
  return { ...w, type: "table", query: { dataset: ds.name, filters: w.query.filters, columns, limit: w.query.limit ?? 25 } };
}

/** "Revenue by brand and month" — the title a tile gets until someone types one. */
export function autoTitle(w: Widget, ds: CatalogDataset | undefined): string {
  if (isList(w)) return ds?.title ?? "List";
  const m = metricKeys(w)[0];
  const what = m === "count" ? "Count" : m ? labelFor(m) : "Count";
  const by = (w.query.group_by ?? []).map((g) => {
    const { column, bucket } = parseGroupKey(g);
    return bucket ? bucket : labelFor(column).toLowerCase();
  });
  return by.length ? `${what} by ${by.join(" and ")}` : what;
}
