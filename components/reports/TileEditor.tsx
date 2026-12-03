"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, Plus, Search, Sparkles, X } from "lucide-react";
import SlideOver from "@/components/ui/SlideOver";
import { openHelpAssistant } from "@/components/HelpAssistant";
import type { CatalogDataset, QuerySpec } from "@/lib/assistant/dataCatalog";
import { reportsApi } from "@/lib/reports/client";
import { BUCKETS, parseGroupKey, type Bucket } from "@/lib/reports/dates";
import type { ReportPeriod } from "@/lib/reports/reportPeriod";
import { lintWidgets } from "@/lib/reports/rules";
import { labelFor, metricKeys } from "@/lib/reports/shape";
import {
  SHOW_AS,
  autoTitle,
  canShowAs,
  coerce,
  filterable,
  groupable,
  isList,
  kindOf,
  listable,
  newTile,
  numeric,
  showAsOf,
  switchDataset,
  toList,
  type ShowAs,
} from "@/lib/reports/tileEditor";
import type { ValueFormat, Widget, WidgetResult } from "@/lib/reports/types";
import { KpiTile, WidgetBody } from "./WidgetView";

/* The tile editor: change any report tile by hand — what it shows (Show as),
   which data, the measure, how it's grouped, filters, top-N and format — with a
   live preview for the report's period and the house rules checked as you go.
   Edits the stored definition; the report's period still sets the dates. */

type Filter = NonNullable<QuerySpec["filters"]>[number];
type Metric = NonNullable<QuerySpec["metrics"]>[number];

let catalogCache: Promise<CatalogDataset[]> | null = null;
const loadCatalog = () =>
  (catalogCache ??= reportsApi<{ datasets: CatalogDataset[] }>("/api/reports/catalog")
    .then((r) => r.datasets)
    .catch((e) => {
      catalogCache = null;
      throw e;
    }));

const valuesCache = new Map<string, Promise<{ value: string | number | boolean; count: number }[]>>();
const loadValues = (dataset: string, column: string) => {
  const k = `${dataset}:${column}`;
  if (!valuesCache.has(k)) {
    valuesCache.set(
      k,
      reportsApi<{ values: { value: string | number | boolean; count: number }[] }>(
        `/api/reports/values?dataset=${encodeURIComponent(dataset)}&column=${encodeURIComponent(column)}`,
      )
        .then((r) => r.values)
        .catch((e) => {
          valuesCache.delete(k);
          throw e;
        }),
    );
  }
  return valuesCache.get(k)!;
};

const FN_LABEL: Record<Metric["fn"], string> = { sum: "Total", count: "Count", avg: "Average", min: "Lowest", max: "Highest" };
const BUCKET_LABEL: Record<Bucket, string> = { day: "Day", week: "Week", month: "Month", quarter: "Quarter", year: "Year" };
const RELATIVE_DATES = [
  { v: "@today", l: "Today" },
  { v: "@today-7d", l: "7 days ago" },
  { v: "@today-30d", l: "30 days ago" },
  { v: "@today-90d", l: "90 days ago" },
  { v: "@today-1y", l: "A year ago" },
  { v: "@start_of_month", l: "Start of this month" },
  { v: "@start_of_quarter", l: "Start of this quarter" },
  { v: "@start_of_year", l: "Start of this year" },
];

const colLabel = (c: string) => labelFor(c);

export default function TileEditor({
  open,
  initial,
  isNew,
  period,
  reportTitle,
  reportId,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: Widget | null;
  isNew: boolean;
  period: ReportPeriod;
  reportTitle: string;
  reportId: string;
  onClose: () => void;
  onSave: (w: Widget) => Promise<void>;
}) {
  const [catalog, setCatalog] = useState<CatalogDataset[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [w, setW] = useState<Widget | null>(initial);
  const [titleTouched, setTitleTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setW(initial);
    setTitleTouched(!!initial?.title);
    setSaveError(null);
  }, [open, initial, isNew]);

  useEffect(() => {
    if (!open || catalog) return;
    loadCatalog()
      .then(setCatalog)
      .catch((e) => setCatalogError(e instanceof Error ? e.message : "Couldn't load the data list."));
  }, [open, catalog]);

  const ds = useMemo(() => catalog?.find((d) => d.name === w?.query.dataset), [catalog, w?.query.dataset]);
  // A brand-new tile starts on sales (or the first data set) once the catalog is in.
  useEffect(() => {
    if (!open || !catalog || w) return;
    const first = catalog.find((d) => d.name === "sales_by_product_month") ?? catalog[0];
    if (first) setW(newTile(first));
  }, [open, catalog, w]);

  const tile = useMemo(() => {
    if (!w) return null;
    // Half-filled filters (no value picked yet) don't count until they're finished.
    const filters = (w.query.filters ?? []).filter(
      (f) => f.op === "is_null" || f.op === "not_null" || (Array.isArray(f.value) ? f.value.length > 0 : f.value !== undefined && f.value !== ""),
    );
    const clean: Widget = { ...w, query: { ...w.query, filters } };
    return titleTouched ? clean : { ...clean, title: autoTitle(clean, ds) };
  }, [w, ds, titleTouched]);

  /* ── Live preview (debounced) ─────────────────────────────────────── */
  const [preview, setPreview] = useState<{ effective: Widget; result: WidgetResult } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const seq = useRef(0);
  const specKey = tile ? JSON.stringify({ ...tile, title: "", note: "" }) : "";
  useEffect(() => {
    if (!open || !tile) return;
    const my = ++seq.current;
    setPreviewing(true);
    const t = setTimeout(async () => {
      try {
        const out = await reportsApi<{ effective: Widget[]; results: WidgetResult[] }>("/api/reports/preview", {
          method: "POST",
          body: { widgets: [tile], period },
        });
        if (my !== seq.current) return;
        setPreview({ effective: out.effective[0], result: out.results[0] });
        setPreviewError(null);
      } catch (e) {
        if (my !== seq.current) return;
        setPreview(null);
        setPreviewError(e instanceof Error ? e.message : "Couldn't run this tile.");
      } finally {
        if (my === seq.current) setPreviewing(false);
      }
    }, 450);
    return () => clearTimeout(t);
    // specKey captures every query/shape change; the title doesn't need a re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, specKey, JSON.stringify(period)]);

  const lints = useMemo(() => (tile ? lintWidgets([tile]).filter((l) => l.widget !== "(report)") : []), [tile]);
  const errors = lints.filter((l) => l.level === "error");
  const warnings = lints.filter((l) => l.level === "warning");

  if (!open && !w) return null;

  const set = (next: Widget) => setW(next);
  const setQuery = (p: Partial<QuerySpec>) => w && set({ ...w, query: { ...w.query, ...p } });
  const showAs = w ? showAsOf(w) : "bar";

  async function save() {
    if (!tile) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave({ ...tile, title: tile.title.trim() || autoTitle(tile, ds) });
      onClose();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Couldn't save the tile.");
    } finally {
      setSaving(false);
    }
  }

  const canSave = !!tile && !!ds && !errors.length && !previewError && !saving;

  return (
    <SlideOver open={open} onClose={onClose} widthClass="max-w-[1100px]">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">{isNew ? "Add a tile" : "Edit tile"}</div>
          <div className="text-sm font-semibold text-ink">{tile?.title || "New tile"}</div>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-muted hover:text-ink" aria-label="Close">
          <X className="h-4 w-4" />
        </button>
      </div>

      {catalogError ? (
        <div className="p-6 text-sm text-critical">{catalogError} Close this and try again.</div>
      ) : !catalog || !w || !tile ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your data…
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1fr_400px] lg:overflow-hidden">
          {/* Preview */}
          <div className="min-w-0 space-y-3 bg-surface-sunken/60 p-5 lg:overflow-y-auto">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>Preview for this report&rsquo;s period</span>
              {previewing && (
                <span className="flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> Updating…
                </span>
              )}
            </div>
            {previewError ? (
              <div className="flex gap-2 rounded-2xl border border-line bg-surface p-5 text-sm text-critical">
                <AlertTriangle className="h-4 w-4 shrink-0" /> {previewError}
              </div>
            ) : tile.type === "kpi" ? (
              <div className="max-w-xs">
                <KpiTile w={preview ? { ...preview.effective, title: tile.title } : tile} r={preview?.result} />
              </div>
            ) : (
              <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <h2 className="text-sm font-semibold text-ink">{tile.title}</h2>
                {tile.note && <p className="mt-0.5 text-xs text-ink-muted">{tile.note}</p>}
                <div className="mt-3">
                  <WidgetBody w={preview ? { ...preview.effective, title: tile.title } : tile} r={preview?.result} />
                </div>
              </section>
            )}

            {(errors.length > 0 || warnings.length > 0) && (
              <div className="space-y-1.5">
                {errors.map((l, i) => (
                  <div key={`e${i}`} className="flex gap-2 rounded-xl bg-critical-soft px-3 py-2 text-xs text-critical">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span>{l.message}</span>
                  </div>
                ))}
                {warnings.map((l, i) => (
                  <div key={`w${i}`} className="flex gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> <span>{l.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Shelves */}
          <div className="min-h-0 space-y-5 border-l border-line p-5 lg:overflow-y-auto">
            <Shelf label="Title">
              <input
                value={tile.title}
                onChange={(e) => {
                  setTitleTouched(true);
                  set({ ...w, title: e.target.value });
                }}
                className={inputCls}
                placeholder="What this shows"
              />
              <input
                value={w.note ?? ""}
                onChange={(e) => set({ ...w, note: e.target.value || undefined })}
                className={clsx(inputCls, "mt-1.5 text-xs")}
                placeholder="Note under the title (optional)"
              />
            </Shelf>

            <Shelf label="Show as">
              <div className="grid grid-cols-4 gap-1">
                {SHOW_AS.map((s) => (
                  <button
                    key={s.key}
                    onClick={() => ds && set(coerce(w, s.key as ShowAs, ds))}
                    disabled={!!ds && !canShowAs(ds, s.key)}
                    title={ds && !canShowAs(ds, s.key) ? `${ds.title} doesn't have the columns a ${s.label.toLowerCase()} needs.` : undefined}
                    className={clsx(
                      "rounded-lg border px-2 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40",
                      showAs === s.key ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-surface text-ink-secondary hover:border-line-strong",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </Shelf>

            <Shelf label="Data">
              <select
                value={w.query.dataset}
                onChange={(e) => {
                  const next = catalog.find((d) => d.name === e.target.value);
                  if (next) set(switchDataset(w, next));
                }}
                className={inputCls}
              >
                {catalog.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.title}
                  </option>
                ))}
              </select>
              {ds && <p className="mt-1 line-clamp-3 text-[11px] text-ink-subtle">{ds.description}</p>}
            </Shelf>

            {ds && w.type === "table" && (
              <Shelf label="Table shows">
                <Segmented
                  value={isList(w) ? "list" : "summary"}
                  options={[
                    { v: "summary", l: "A summary" },
                    { v: "list", l: "A list of rows" },
                  ]}
                  onChange={(v) => set(v === "list" ? toList(w, ds) : coerce({ ...w, query: { ...w.query, columns: undefined } }, "table", ds))}
                />
              </Shelf>
            )}

            {ds && !isList(w) && <MeasureShelf w={w} ds={ds} onChange={(metrics) => setQuery({ metrics })} />}
            {ds && !isList(w) && w.type !== "kpi" && <GroupShelf w={w} ds={ds} onChange={(group_by) => setQuery({ group_by })} />}
            {ds && isList(w) && <ColumnsShelf w={w} ds={ds} onChange={(columns) => setQuery({ columns })} />}

            {ds && <FilterShelf w={w} ds={ds} onChange={(filters) => setQuery({ filters })} />}

            {ds && (w.type === "table" || w.type === "pivot" || (w.type === "chart" && !parseGroupKey(w.query.group_by?.[0] ?? "").bucket && kindOf(ds, w.query.group_by?.[0] ?? "") !== "date")) && (
              <SortShelf w={w} onChange={(p) => setQuery(p)} />
            )}

            <Shelf label="Format">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={w.format ?? ""}
                  onChange={(e) => set({ ...w, format: (e.target.value || undefined) as ValueFormat | undefined })}
                  className={clsx(inputCls, "w-36")}
                >
                  <option value="">Automatic</option>
                  <option value="money">Dollars</option>
                  <option value="number">Number</option>
                  <option value="percent">Percent</option>
                </select>
                {w.type !== "kpi" && (
                  <Segmented
                    value={w.size === "half" ? "half" : "full"}
                    options={[
                      { v: "half", l: "Half width" },
                      { v: "full", l: "Full width" },
                    ]}
                    onChange={(v) => set({ ...w, size: v as Widget["size"] })}
                  />
                )}
              </div>
            </Shelf>

            <button
              onClick={() => {
                onClose();
                openHelpAssistant(
                  `On my report "${reportTitle}" (id ${reportId}), change the tile "${tile.title}"${isNew ? " (not added yet)" : ""}: `,
                  { fresh: true },
                );
              }}
              className="flex items-center gap-1.5 text-xs font-medium text-accent-700 hover:underline"
            >
              <Sparkles className="h-3.5 w-3.5" /> Ask Sage to change this instead
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
        <div className="min-w-0 text-xs text-critical">
          {saveError ?? (errors.length ? "Fix the red note on the left before saving." : previewError ? "This tile can't run yet — change the shelves above." : "")}
        </div>
        <div className="flex shrink-0 gap-2">
          <button onClick={onClose} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink-secondary hover:border-line-strong">
            Cancel
          </button>
          <button
            onClick={save}
            disabled={!canSave}
            className="flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : isNew ? <Plus className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {isNew ? "Add to report" : "Save tile"}
          </button>
        </div>
      </div>
    </SlideOver>
  );
}

/* ── Shelves ──────────────────────────────────────────────────────── */

const inputCls = "w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink focus:border-brand-600 focus:outline-none";
const smallBtn = "flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline disabled:opacity-40 disabled:no-underline";

function Shelf({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-ink">{label}</span>
        {hint && <span className="text-[11px] text-ink-subtle">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: { v: string; l: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={clsx("rounded-md px-2.5 py-1 text-xs", value === o.v ? "bg-brand-700 text-white" : "text-ink-secondary hover:text-ink")}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

function MeasureShelf({ w, ds, onChange }: { w: Widget; ds: CatalogDataset; onChange: (m: Metric[]) => void }) {
  const metrics = w.query.metrics?.length ? w.query.metrics : [{ fn: "count" as const }];
  const nums = numeric(ds);
  // Several measures only where the chart draws one series per measure.
  const multi = (w.type === "chart" && (w.query.group_by?.length ?? 0) < 2 && w.chart !== "pie") || w.type === "table";
  const value = (m: Metric) => (m.fn === "count" && !m.column ? "count:" : `${m.fn}:${m.column ?? ""}`);
  const parse = (v: string): Metric => {
    const [fn, column] = v.split(":");
    return column ? { fn: fn as Metric["fn"], column } : { fn: "count" };
  };
  return (
    <Shelf label="Measure" hint={multi ? undefined : "one measure for this view"}>
      <div className="space-y-1.5">
        {metrics.map((m, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <select
              value={value(m)}
              onChange={(e) => onChange(metrics.map((x, j) => (j === i ? parse(e.target.value) : x)))}
              className={inputCls}
            >
              <option value="count:">Count of rows</option>
              {nums.map((c) =>
                (["sum", "avg", "min", "max"] as const).map((fn) => (
                  <option key={`${fn}:${c.name}`} value={`${fn}:${c.name}`}>
                    {FN_LABEL[fn]} {colLabel(c.name).toLowerCase()}
                  </option>
                )),
              )}
            </select>
            {metrics.length > 1 && (
              <button onClick={() => onChange(metrics.filter((_, j) => j !== i))} className="rounded p-1 text-ink-subtle hover:text-critical" aria-label="Remove measure">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      {multi && metrics.length < 4 && (
        <button
          className={clsx(smallBtn, "mt-1.5")}
          onClick={() => {
            const used = new Set(metricKeys(w));
            const next = nums.find((c) => !used.has(`sum_${c.name}`));
            onChange([...metrics, next ? { fn: "sum", column: next.name } : { fn: "count" }]);
          }}
        >
          <Plus className="h-3 w-3" /> Add a measure
        </button>
      )}
    </Shelf>
  );
}

function GroupShelf({ w, ds, onChange }: { w: Widget; ds: CatalogDataset; onChange: (g: string[]) => void }) {
  const groups = w.query.group_by ?? [];
  const cols = groupable(ds);
  const pie = w.type === "chart" && w.chart === "pie";
  const pivot = w.type === "pivot";
  const timeChart = w.type === "chart" && (w.chart === "line" || w.chart === "area");
  const slots: { label: string; required: boolean }[] = pivot
    ? [
        { label: "Rows", required: true },
        { label: "Columns", required: true },
      ]
    : w.type === "table"
      ? [
          { label: "Group rows by", required: true },
          { label: "Then by", required: false },
          { label: "And then by", required: false },
        ]
      : pie
        ? [{ label: "Slices", required: true }]
        : [
            { label: timeChart ? "Over time (x axis)" : "X axis", required: true },
            { label: "Split by (series)", required: false },
          ];

  const setSlot = (i: number, key: string | null) => {
    const next = [...groups];
    if (key === null) next.splice(i, 1);
    else next[i] = key;
    onChange(next.filter(Boolean).slice(0, slots.length));
  };

  return (
    <>
      {slots.map((slot, i) => {
        const key = groups[i];
        if (!key && i > 0 && !groups[i - 1]) return null;
        const { column, bucket } = key ? parseGroupKey(key) : { column: "", bucket: null };
        const isDate = !!column && kindOf(ds, column) === "date";
        return (
          <Shelf key={slot.label} label={slot.label}>
            <div className="flex items-center gap-1.5">
              <select
                value={column}
                onChange={(e) => {
                  const c = e.target.value;
                  if (!c) return setSlot(i, null);
                  setSlot(i, kindOf(ds, c) === "date" ? `${c}:${bucket ?? "month"}` : c);
                }}
                className={inputCls}
              >
                {!slot.required && <option value="">None</option>}
                {cols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {colLabel(c.name)}
                    {c.kind === "date" ? " (date)" : ""}
                  </option>
                ))}
              </select>
              {isDate && (
                <select value={bucket ?? "month"} onChange={(e) => setSlot(i, `${column}:${e.target.value}`)} className={clsx(inputCls, "w-28")}>
                  {BUCKETS.map((b) => (
                    <option key={b} value={b}>
                      {BUCKET_LABEL[b]}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {isDate && column === ds.dateColumn && (
              <p className="mt-1 text-[11px] text-ink-subtle">The report&rsquo;s period picks day, week or month when it runs.</p>
            )}
          </Shelf>
        );
      })}
    </>
  );
}

function ColumnsShelf({ w, ds, onChange }: { w: Widget; ds: CatalogDataset; onChange: (c: string[]) => void }) {
  const chosen = w.query.columns ?? [];
  return (
    <Shelf label="Columns" hint={`${chosen.length} picked`}>
      <div className="grid max-h-56 grid-cols-2 gap-x-3 gap-y-1 overflow-y-auto rounded-lg border border-line p-2">
        {listable(ds).map((c) => (
          <label key={c.name} className="flex items-center gap-1.5 text-xs text-ink-secondary">
            <input
              type="checkbox"
              checked={chosen.includes(c.name)}
              onChange={(e) => onChange(e.target.checked ? [...chosen, c.name] : chosen.filter((x) => x !== c.name))}
            />
            <span className="truncate">{colLabel(c.name)}</span>
          </label>
        ))}
      </div>
    </Shelf>
  );
}

function SortShelf({ w, onChange }: { w: Widget; onChange: (p: Partial<QuerySpec>) => void }) {
  const keys = isList(w) ? (w.query.columns ?? []) : [...(w.query.group_by ?? []), ...metricKeys(w)];
  const pie = w.type === "chart" && w.chart === "pie";
  return (
    <Shelf label="Sort & limit">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-secondary">
        <span>Top</span>
        <input
          type="number"
          min={1}
          max={pie ? 6 : 250}
          value={w.query.limit ?? ""}
          placeholder="all"
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            onChange({ limit: Number.isFinite(n) && n > 0 ? Math.min(n, pie ? 6 : 250) : undefined });
          }}
          className={clsx(inputCls, "w-20")}
        />
        <span>by</span>
        <select value={w.query.order_by ?? ""} onChange={(e) => onChange({ order_by: e.target.value || undefined })} className={clsx(inputCls, "w-auto flex-1")}>
          <option value="">{isList(w) ? "Default order" : "Biggest measure"}</option>
          {keys.map((k) => (
            <option key={k} value={k}>
              {labelFor(k)}
            </option>
          ))}
        </select>
        {w.query.order_by && (
          <select
            value={w.query.descending ? "desc" : "asc"}
            onChange={(e) => onChange({ descending: e.target.value === "desc" })}
            className={clsx(inputCls, "w-auto")}
          >
            <option value="desc">High → low</option>
            <option value="asc">Low → high</option>
          </select>
        )}
      </div>
    </Shelf>
  );
}

/* ── Filters ──────────────────────────────────────────────────────── */

const OPS_BY_KIND: Record<string, { op: Filter["op"]; l: string }[]> = {
  category: [
    { op: "in", l: "is" },
    { op: "neq", l: "is not" },
    { op: "contains", l: "contains" },
    { op: "is_null", l: "is empty" },
    { op: "not_null", l: "is not empty" },
  ],
  text: [
    { op: "contains", l: "contains" },
    { op: "eq", l: "is exactly" },
    { op: "is_null", l: "is empty" },
    { op: "not_null", l: "is not empty" },
  ],
  number: [
    { op: "gte", l: "at least" },
    { op: "gt", l: "more than" },
    { op: "lte", l: "at most" },
    { op: "lt", l: "less than" },
    { op: "eq", l: "equals" },
    { op: "neq", l: "isn't" },
  ],
  date: [
    { op: "gte", l: "on or after" },
    { op: "lt", l: "before" },
    { op: "is_null", l: "is empty" },
    { op: "not_null", l: "is set" },
  ],
  boolean: [
    { op: "eq", l: "is" },
    { op: "is_null", l: "is empty" },
  ],
};

function filterValues(f: Filter): unknown[] {
  if (f.op === "in") return Array.isArray(f.value) ? f.value : f.value === undefined ? [] : [f.value];
  return f.value === undefined ? [] : [f.value];
}

function FilterShelf({ w, ds, onChange }: { w: Widget; ds: CatalogDataset; onChange: (f: Filter[]) => void }) {
  const filters = w.query.filters ?? [];
  const cols = filterable(ds);
  // A dataset's own date column is set by the report period — those filters are hidden here (the period replaces them).
  const shown = filters.map((f, i) => ({ f, i })).filter(({ f }) => f.column !== ds.dateColumn);
  const update = (i: number, f: Filter) => onChange(filters.map((x, j) => (j === i ? f : x)));
  const remove = (i: number) => onChange(filters.filter((_, j) => j !== i));

  return (
    <Shelf label="Filters" hint={ds.dateColumn ? "dates come from the report's period" : undefined}>
      <div className="space-y-2">
        {shown.map(({ f, i }) => (
          <FilterRow key={i} f={f} ds={ds} cols={cols.map((c) => c.name)} onChange={(nf) => update(i, nf)} onRemove={() => remove(i)} />
        ))}
        {!shown.length && <div className="text-xs text-ink-subtle">No filters — every row counts.</div>}
      </div>
      <button
        className={clsx(smallBtn, "mt-1.5")}
        disabled={!cols.length}
        onClick={() => {
          const c = cols.find((x) => x.kind === "category") ?? cols[0];
          const op = OPS_BY_KIND[c.kind === "json" ? "text" : c.kind][0].op;
          onChange([...filters, { column: c.name, op, value: op === "in" ? [] : c.kind === "boolean" ? true : undefined }]);
        }}
      >
        <Plus className="h-3 w-3" /> Add a filter
      </button>
    </Shelf>
  );
}

function FilterRow({ f, ds, cols, onChange, onRemove }: { f: Filter; ds: CatalogDataset; cols: string[]; onChange: (f: Filter) => void; onRemove: () => void }) {
  const kind = kindOf(ds, f.column) ?? "text";
  const ops = OPS_BY_KIND[kind === "json" ? "text" : kind];
  const needsValue = f.op !== "is_null" && f.op !== "not_null";
  return (
    <div className="rounded-xl border border-line bg-surface p-2">
      <div className="flex items-center gap-1.5">
        <select
          value={f.column}
          onChange={(e) => {
            const k = kindOf(ds, e.target.value) ?? "text";
            const op = OPS_BY_KIND[k === "json" ? "text" : k][0].op;
            onChange({ column: e.target.value, op, value: op === "in" ? [] : k === "boolean" ? true : undefined });
          }}
          className={clsx(inputCls, "py-1 text-xs")}
        >
          {cols.map((c) => (
            <option key={c} value={c}>
              {colLabel(c)}
            </option>
          ))}
        </select>
        <select
          value={f.op === "eq" && kind === "category" ? "in" : f.op}
          onChange={(e) => {
            const op = e.target.value as Filter["op"];
            const vals = filterValues(f);
            onChange({ ...f, op, value: op === "in" ? vals : op === "is_null" || op === "not_null" ? undefined : vals[0] });
          }}
          className={clsx(inputCls, "w-32 py-1 text-xs")}
        >
          {ops.map((o) => (
            <option key={o.op} value={o.op}>
              {o.l}
            </option>
          ))}
        </select>
        <button onClick={onRemove} className="rounded p-1 text-ink-subtle hover:text-critical" aria-label="Remove filter">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {needsValue && (
        <div className="mt-1.5">
          {kind === "boolean" ? (
            <Segmented
              value={String(f.value !== false)}
              options={[
                { v: "true", l: "Yes" },
                { v: "false", l: "No" },
              ]}
              onChange={(v) => onChange({ ...f, value: v === "true" })}
            />
          ) : kind === "number" ? (
            <input
              type="number"
              value={typeof f.value === "number" ? f.value : ""}
              onChange={(e) => onChange({ ...f, value: e.target.value === "" ? undefined : Number(e.target.value) })}
              className={clsx(inputCls, "py-1 text-xs")}
            />
          ) : kind === "date" ? (
            <select value={String(f.value ?? "")} onChange={(e) => onChange({ ...f, value: e.target.value })} className={clsx(inputCls, "py-1 text-xs")}>
              <option value="" disabled>
                Pick a date…
              </option>
              {RELATIVE_DATES.map((d) => (
                <option key={d.v} value={d.v}>
                  {d.l}
                </option>
              ))}
            </select>
          ) : f.op === "in" || f.op === "eq" || f.op === "neq" ? (
            <ValuePicker
              key={`${ds.name}:${f.column}`}
              dataset={ds.name}
              column={f.column}
              multi={f.op === "in" || (f.op === "eq" && kind === "category")}
              selected={filterValues(f)}
              onChange={(vals) =>
                onChange(f.op === "in" || (f.op === "eq" && kind === "category") ? { ...f, op: vals.length === 1 ? "eq" : "in", value: vals.length === 1 ? vals[0] : vals } : { ...f, value: vals[0] })
              }
            />
          ) : (
            <input
              value={String(f.value ?? "")}
              onChange={(e) => onChange({ ...f, value: e.target.value })}
              placeholder="Text to look for"
              className={clsx(inputCls, "py-1 text-xs")}
            />
          )}
        </div>
      )}
    </div>
  );
}

function ValuePicker({
  dataset,
  column,
  multi,
  selected,
  onChange,
}: {
  dataset: string;
  column: string;
  multi: boolean;
  selected: unknown[];
  onChange: (v: unknown[]) => void;
}) {
  const [values, setValues] = useState<{ value: string | number | boolean; count: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    let live = true;
    loadValues(dataset, column)
      .then((v) => live && setValues(v))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load values."));
    return () => {
      live = false;
    };
  }, [dataset, column]);

  const isOn = (v: unknown) => selected.some((s) => String(s) === String(v));
  const toggle = (v: unknown) => {
    if (!multi) return onChange([v]);
    onChange(isOn(v) ? selected.filter((s) => String(s) !== String(v)) : [...selected, v]);
  };
  // Values already chosen stay visible even if they're not in the top 100.
  const list = [
    ...selected.filter((s) => !values?.some((v) => String(v.value) === String(s))).map((s) => ({ value: s as string, count: 0 })),
    ...(values ?? []),
  ].filter((v) => !q || String(v.value).toLowerCase().includes(q.toLowerCase()));

  if (error) return <div className="text-xs text-critical">{error}</div>;
  if (!values)
    return (
      <div className="flex items-center gap-1 text-xs text-ink-muted">
        <Loader2 className="h-3 w-3 animate-spin" /> Loading values…
      </div>
    );
  return (
    <div className="rounded-lg border border-line">
      {(values.length > 8 || q) && (
        <div className="flex items-center gap-1 border-b border-line px-2">
          <Search className="h-3 w-3 text-ink-subtle" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search values" className="w-full py-1 text-xs focus:outline-none" />
        </div>
      )}
      <div className="max-h-40 overflow-y-auto py-1">
        {list.map((v) => (
          <label key={String(v.value)} className="flex cursor-pointer items-center gap-2 px-2 py-0.5 text-xs text-ink-secondary hover:bg-surface-muted">
            <input type={multi ? "checkbox" : "radio"} checked={isOn(v.value)} onChange={() => toggle(v.value)} />
            <span className="min-w-0 flex-1 truncate">{String(v.value)}</span>
            {v.count > 0 && <span className="tabular-nums text-ink-subtle">{v.count.toLocaleString()}</span>}
          </label>
        ))}
        {!list.length && <div className="px-2 py-1 text-xs text-ink-subtle">No values found.</div>}
      </div>
    </div>
  );
}
