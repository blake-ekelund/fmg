"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { ArrowRight, BarChart3, Building2, Loader2, Mail, Package, ShoppingCart, Sparkles, Users } from "lucide-react";
import { reportsApi } from "@/lib/reports/client";
import { STARTERS, type Starter, type StarterIcon } from "@/lib/reports/starters";
import type { Report } from "@/lib/reports/types";

/* How a new report starts: one of six ready-made reports (opens as an unsaved
   preview on live data) or a description to Sage. Used inline when there are
   no reports yet, and inside the "Create new report" dialog. */

const ICONS: Record<StarterIcon, typeof BarChart3> = {
  sales: BarChart3,
  products: Package,
  accounts: Building2,
  orders: ShoppingCart,
  shoppers: Users,
  email: Mail,
};

/** What a starter holds, in a few words: "4 numbers · 3 charts · 1 table". */
function contents(s: Starter): string {
  const n = (type: string) => s.widgets.filter((w) => w.type === type).length;
  const part = (count: number, one: string, many: string) => (count ? `${count} ${count === 1 ? one : many}` : null);
  return [part(n("kpi"), "number", "numbers"), part(n("chart"), "chart", "charts"), part(n("table") + n("pivot"), "table", "tables")]
    .filter(Boolean)
    .join(" · ");
}

export default function StarterPicker({ onAskSage }: { onAskSage: () => void }) {
  const router = useRouter();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");

  async function describe() {
    const q = question.trim();
    if (!q || opening) return;
    setOpening("describe");
    setError(null);
    try {
      // A blank preview; Sage names it from the question once it answers.
      const { report } = await reportsApi<{ report: Report }>("/api/reports", {
        method: "POST",
        body: { title: "Untitled report", widgets: [], draft: true },
      });
      router.push(`/reports/${report.id}?ask=${encodeURIComponent(q)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the report.");
      setOpening(null);
    }
  }

  async function open(s: Starter) {
    if (opening) return;
    setOpening(s.key);
    setError(null);
    try {
      const { report } = await reportsApi<{ report: Report }>("/api/reports", {
        method: "POST",
        body: { title: s.title, description: s.description, widgets: s.widgets, period: s.period, draft: true },
      });
      router.push(`/reports/${report.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that report.");
      setOpening(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Describe it: a blank preview report opens and Sage's tray offers tiles for the question. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void describe();
        }}
        className="rounded-2xl border border-accent-300 bg-accent-50 px-5 py-4"
      >
        <div className="flex items-start gap-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-accent-600 shadow-card">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-ink">Describe the report you want</div>
            <div className="text-sm text-ink-secondary">Sage offers a few tiles that answer it, running on your live numbers. Pick the ones you like; nothing is saved until you say so.</div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. wholesale revenue by rep this quarter against last year"
                maxLength={500}
                className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-brand-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!question.trim() || !!opening}
                className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {opening === "describe" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Show me options
              </button>
            </div>
            <button type="button" onClick={onAskSage} className="mt-2 text-xs text-ink-muted hover:text-ink hover:underline">
              Rather talk it through? Chat with Sage instead.
            </button>
          </div>
        </div>
      </form>

      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Or start from a ready-made report</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {STARTERS.map((s) => {
            const Icon = ICONS[s.icon];
            const busy = opening === s.key;
            return (
              <button
                key={s.key}
                onClick={() => void open(s)}
                disabled={!!opening}
                className={clsx(
                  "flex h-full flex-col rounded-2xl border border-line bg-surface p-4 text-left shadow-card transition",
                  opening && !busy ? "opacity-50" : "hover:border-brand-400 hover:shadow-md",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                  </span>
                  <span className="text-sm font-semibold text-ink">{s.title}</span>
                </span>
                <span className="mt-2 flex-1 text-sm text-ink-secondary">{s.blurb}</span>
                <span className="mt-3 text-xs text-ink-muted">{busy ? "Building it on your live numbers…" : contents(s)}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          A ready-made report opens as a preview on your live numbers. Change the dates, the tiles or the charts, then save it. Nothing joins the team&rsquo;s list until you do.
        </p>
      </div>

      {error && <p className="text-sm text-critical">{error}</p>}
    </div>
  );
}
