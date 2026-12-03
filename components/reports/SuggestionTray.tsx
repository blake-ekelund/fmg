"use client";

import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Loader2, Pencil, Plus, Sparkles } from "lucide-react";
import { reportsApi } from "@/lib/reports/client";
import type { ReportPeriod } from "@/lib/reports/reportPeriod";
import type { Widget, WidgetResult } from "@/lib/reports/types";
import { KpiTile, WidgetBody } from "./WidgetView";

/* Sage's tray on a report: ask a question and Sage offers a few different
   tiles that answer it (or, with no question, what the report is missing).
   Each card is the real tile, already run on live numbers for the report's
   period — Add puts it on the report, Edit first opens it in the tile editor. */

type Option = { why: string; widget: Widget; effective: Widget; result: WidgetResult };

const KIND_LABEL: Record<string, string> = {
  kpi: "Number",
  bar: "Bar chart",
  stacked_bar: "Stacked bar",
  line: "Line chart",
  area: "Area chart",
  pie: "Pie",
  pivot: "Pivot",
  table: "Table",
};
const kindOf = (w: Widget) => KIND_LABEL[w.type === "chart" ? (w.chart ?? "bar") : w.type] ?? w.type;

const EXAMPLES = ["Which reps are growing wholesale this year?", "Top NI products by revenue", "How are D2C orders trending?"];

export default function SuggestionTray({
  reportId,
  period,
  empty,
  autoQuestion,
  onAdd,
  onEditFirst,
  onTitle,
}: {
  reportId: string;
  period: ReportPeriod;
  /** The report has no tiles yet — the tray is the way to start. */
  empty: boolean;
  /** Asked once on arrival (from "Describe the report you want"). */
  autoQuestion?: string | null;
  onAdd: (w: Widget) => Promise<void>;
  onEditFirst: (w: Widget) => void;
  onTitle?: (title: string) => void;
}) {
  const [question, setQuestion] = useState(autoQuestion ?? "");
  const [asked, setAsked] = useState<string | null>(null);
  const [options, setOptions] = useState<Option[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);

  async function ask(q: string) {
    setBusy(true);
    setError(null);
    setOptions(null);
    setAdded(new Set());
    setAsked(q || null);
    try {
      const out = await reportsApi<{ title: string | null; suggestions: Option[] }>(`/api/reports/${reportId}/suggest`, {
        method: "POST",
        body: { question: q || undefined, period },
      });
      setOptions(out.suggestions);
      if (out.title) onTitle?.(out.title);
      if (!out.suggestions.length) {
        setError(q ? "Sage couldn't build a working tile for that. Try asking it another way, or name the data (orders, sales, customers…)." : "Sage didn't find anything worth adding right now.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sage couldn't come up with tiles just now. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  // "Describe the report you want" lands here with its question: ask it once.
  const autoAsked = useRef(false);
  useEffect(() => {
    if (!autoQuestion || autoAsked.current) return;
    autoAsked.current = true;
    void ask(autoQuestion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoQuestion]);

  async function add(o: Option) {
    setAdding(o.widget.id);
    setError(null);
    try {
      await onAdd(o.widget);
      setAdded((s) => new Set(s).add(o.widget.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add that tile.");
    } finally {
      setAdding(null);
    }
  }

  return (
    <section className={clsx("rounded-2xl border p-5", empty ? "border-accent-300 bg-accent-50" : "border-accent-200 bg-accent-50/40")}>
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-accent-600 shadow-card">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-ink">{empty ? "What do you want to see?" : "Ask Sage for tiles"}</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Ask a question and pick from a few ways to show the answer. Each option is already running on your live numbers.
          </p>
        </div>
      </div>

      <form
        className="mt-3 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim() && !busy) void ask(question.trim());
        }}
      >
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. which reps are growing wholesale this year?"
          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-600 focus:outline-none"
          maxLength={500}
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50"
        >
          {busy && asked ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Show me options
        </button>
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {empty
          ? EXAMPLES.map((ex) => (
              <button key={ex} disabled={busy} onClick={() => { setQuestion(ex); void ask(ex); }} className="text-ink-secondary hover:text-brand-700 hover:underline disabled:opacity-50">
                {ex}
              </button>
            ))
          : (
            <button disabled={busy} onClick={() => void ask("")} className="font-medium text-accent-700 hover:underline disabled:opacity-50">
              Or: what&rsquo;s missing from this report?
            </button>
          )}
      </div>

      {busy && (
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-1.5 text-xs text-ink-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sage is designing options and testing each one on your numbers… (about 20 seconds)
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-56 animate-pulse rounded-xl border border-line bg-surface" />
            ))}
          </div>
        </div>
      )}

      {error && !busy && <p className="mt-3 text-sm text-critical">{error}</p>}

      {options && options.length > 0 && !busy && (
        <div className="mt-4">
          {asked && <div className="mb-2 text-xs text-ink-muted">Options for &ldquo;{asked}&rdquo;</div>}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {options.map((o) => {
              const done = added.has(o.widget.id);
              const shown = { ...o.effective, title: o.widget.title };
              return (
                <div key={o.widget.id} className={clsx("flex min-w-0 flex-col rounded-xl border bg-surface p-4", done ? "border-positive/40" : "border-line")}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="rounded-md bg-surface-sunken px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">{kindOf(o.widget)}</span>
                      <div className="mt-1 truncate text-sm font-semibold text-ink">{o.widget.title}</div>
                      <p className="mt-0.5 text-xs text-ink-secondary">{o.why}</p>
                    </div>
                  </div>
                  <div className="mt-3 max-h-72 min-h-0 flex-1 overflow-hidden">
                    {o.widget.type === "kpi" ? <KpiTile w={shown} r={o.result} /> : <WidgetBody w={shown} r={o.result} />}
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-line pt-3">
                    {done ? (
                      <span className="flex items-center gap-1 text-xs font-medium text-positive">
                        <Check className="h-3.5 w-3.5" /> Added to the report
                      </span>
                    ) : (
                      <>
                        <button
                          onClick={() => onEditFirst(o.widget)}
                          disabled={!!adding}
                          className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-ink-secondary hover:border-line-strong hover:text-ink disabled:opacity-50"
                        >
                          <Pencil className="h-3 w-3" /> Edit first
                        </button>
                        <button
                          onClick={() => void add(o)}
                          disabled={!!adding}
                          className="flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white hover:bg-brand-800 disabled:opacity-50"
                        >
                          {adding === o.widget.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} Add
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
