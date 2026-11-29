"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { LayoutGrid, List, Loader2, Plus, Search, X } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { SAGE_REPORT_EVENT, openHelpAssistant } from "@/components/HelpAssistant";
import { reportsApi } from "@/lib/reports/client";
import ReportGallery from "./ReportGallery";
import SavedReportsTable, { type ReportRow } from "./SavedReportsTable";
import StarterPicker from "./StarterPicker";

/* The Reports page.
   - Reading: saved reports as cards with a live headline number and trend
     (ReportGallery), or the management table (SavedReportsTable) behind the
     list toggle — schedule, pause, download, delete.
   - Creating: "Create new report" offers six ready-made reports or a
     description to Sage (StarterPicker). Either way the report opens as an
     unsaved preview; only its creator sees it until they click Save.
   With no reports yet, the starters fill the page instead of an empty table. */

type ListResponse = { ready: boolean; items: ReportRow[]; team: { name: string; email: string }[]; myEmail: string | null };
type View = "cards" | "list";
const VIEW_KEY = "fmg.reports.view";

export const startNewReport = () => openHelpAssistant("I'd like to create a new report.", { fresh: true });

export default function ReportsHome() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("cards");
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");

  useEffect(() => {
    const load = () =>
      reportsApi<ListResponse>("/api/reports")
        .then(setData)
        .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load reports."));
    void load();
    // A report Sage just built shows up without a page reload.
    window.addEventListener(SAGE_REPORT_EVENT, load);
    return () => window.removeEventListener(SAGE_REPORT_EVENT, load);
  }, []);

  // Remember cards vs list between visits.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of a saved preference
      if (saved === "cards" || saved === "list") setView(saved);
    } catch {
      /* private mode — default view */
    }
  }, []);
  function chooseView(v: View) {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  }

  // Esc closes the create dialog.
  useEffect(() => {
    if (!creating) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setCreating(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [creating]);

  const askSage = () => {
    setCreating(false);
    startNewReport();
  };

  const items = useMemo(() => data?.items ?? [], [data]);
  const drafts = useMemo(() => items.filter((r) => r.is_draft), [items]);
  const saved = useMemo(() => items.filter((r) => !r.is_draft), [items]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return saved.filter((r) => words.every((w) => `${r.title} ${r.description ?? ""} ${r.owner_name ?? ""}`.toLowerCase().includes(w)));
  }, [saved, q]);

  const empty = !!data?.ready && items.length === 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <PageMeta title="Reports" description="Live dashboards on your own numbers — start from a ready-made report or describe one to Sage." />

      {error ? (
        <div className="rounded-2xl border border-line bg-surface p-5 text-sm text-critical">{error}</div>
      ) : !data ? (
        <div className="flex items-center gap-2 p-6 text-sm text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : !data.ready ? (
        <div className="rounded-2xl border border-warning/30 bg-warning-soft p-5 text-sm text-warning">
          Saving reports needs a database update (migration 20261031000000).
        </div>
      ) : empty ? (
        /* Nothing yet: the page IS the way to start. */
        <div className="mx-auto max-w-4xl space-y-4 py-2">
          <div>
            <h2 className="text-xl font-semibold text-ink">Build your first report</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              A report is a live dashboard: headline numbers, charts you can click into, an Excel copy, and an email on whatever schedule you set.
            </p>
          </div>
          <StarterPicker onAskSage={askSage} />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-ink-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search reports"
                className="w-full rounded-lg border border-line bg-surface py-2 pl-8 pr-3 text-sm focus:border-brand-400 focus:outline-none"
              />
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div className="flex rounded-lg border border-line bg-surface p-0.5">
                {(["cards", "list"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => chooseView(v)}
                    title={v === "cards" ? "Cards" : "List — schedule, pause, download, delete"}
                    aria-pressed={view === v}
                    className={clsx("rounded-md p-1.5 transition", view === v ? "bg-brand-700 text-white" : "text-ink-muted hover:text-ink")}
                  >
                    {v === "cards" ? <LayoutGrid className="h-4 w-4" /> : <List className="h-4 w-4" />}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setCreating(true)}
                className="flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800"
              >
                <Plus className="h-4 w-4" /> Create new report
              </button>
            </div>
          </div>

          {/* Previews only you can see, waiting to be saved or discarded */}
          {drafts.length > 0 && (
            <section className="space-y-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">Not saved yet</h2>
                <p className="text-xs text-ink-muted">Only you can see these. Open one to save it or discard it; they are removed after 7 days.</p>
              </div>
              <ReportGallery rows={drafts} />
            </section>
          )}

          {saved.length > 0 && (
            <section className="space-y-2">
              {drafts.length > 0 && <h2 className="text-sm font-semibold text-ink">Saved reports</h2>}
              {view === "cards" ? (
                shown.length ? (
                  <ReportGallery rows={shown} />
                ) : (
                  <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center text-sm text-ink-muted">No reports match.</div>
                )
              ) : (
                <SavedReportsTable
                  rows={saved}
                  setRows={(fn) =>
                    setData((d) => (d ? { ...d, items: [...d.items.filter((r) => r.is_draft), ...fn(d.items.filter((r) => !r.is_draft))] } : d))
                  }
                  team={data.team}
                  myEmail={data.myEmail}
                />
              )}
            </section>
          )}
        </>
      )}

      {/* Create dialog */}
      {creating && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onClick={() => setCreating(false)}>
          <div className="w-full max-w-4xl rounded-2xl bg-surface-muted p-5 shadow-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-ink">Create a report</h2>
                <p className="text-sm text-ink-secondary">You see it on your live numbers before anything is saved.</p>
              </div>
              <button onClick={() => setCreating(false)} className="rounded-lg p-1.5 text-ink-muted hover:bg-surface hover:text-ink" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <StarterPicker onAskSage={askSage} />
          </div>
        </div>
      )}
    </div>
  );
}
